import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, Type } from '@google/genai';
import { TASKS_DIR, resolveInside } from './config.ts';
import { getDb, newId, nowIso } from './database.ts';
import { broadcastEvent } from './events.ts';
import { analyzeRepository, getLatestAnalysis } from './analyzerService.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim().length < 10) {
    throw new Error(
      'GEMINI_API_KEY is missing or unconfigured. Please set a valid Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function collectSourceContext(
  repoPath: string,
  analysis: NonNullable<ReturnType<typeof getLatestAnalysis>>,
  area: string
): { sourceSnippets: string; testSnippets: string; candidateFiles: string[] } {
  const allStructureFiles: string[] = analysis.structure?.sampleTree || [];
  const filterByArea = (rel: string) =>
    area === 'all' ||
    (area === '(root)' ? !rel.includes('/') : rel === area || rel.startsWith(`${area}/`));

  const sourceFiles = (analysis.important_files as string[])
    .filter(filterByArea)
    .filter((f) => !f.toLowerCase().includes('test') && !f.toLowerCase().startsWith('readme'));

  const fallbackFiles = allStructureFiles
    .filter(filterByArea)
    .filter((f) => /\.(py|ts|tsx|js|cpp|cc|h|hpp|c)$/i.test(f) && !f.toLowerCase().includes('test'));

  const candidateFiles = Array.from(new Set([...sourceFiles, ...fallbackFiles])).slice(0, 14);
  const testFiles = (analysis.tests as string[]).slice(0, 6);

  let sourceSnippets = '';
  for (const rel of candidateFiles.slice(0, 8)) {
    try {
      const full = resolveInside(repoPath, rel);
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        const content = fs.readFileSync(full, 'utf-8').slice(0, 4500);
        sourceSnippets += `\n--- FILE: ${rel} ---\n${content}\n`;
      }
    } catch {
      // skip
    }
  }

  let testSnippets = '';
  for (const rel of testFiles.slice(0, 4)) {
    try {
      const full = resolveInside(repoPath, rel);
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        const content = fs.readFileSync(full, 'utf-8').slice(0, 3000);
        testSnippets += `\n--- TEST FILE: ${rel} ---\n${content}\n`;
      }
    } catch {
      // skip
    }
  }

  return { sourceSnippets, testSnippets, candidateFiles };
}

interface GeneratedTaskPayload {
  title: string;
  problem_statement: string;
  requirements: string[];
  relevant_files: string[];
  expected_behavior: string;
  acceptance_criteria: string[];
  test_cases: Array<{
    name: string;
    description: string;
    input_or_scenario: string;
    expected_outcome: string;
  }>;
  estimated_complexity: string;
}

const TASK_ARRAY_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING, description: 'Concise engineering task title.' },
      problem_statement: {
        type: Type.STRING,
        description: 'Detailed technical problem statement grounded in the repository.',
      },
      requirements: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Concrete functional and technical requirements.',
      },
      relevant_files: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Exact relative file paths from the repository context.',
      },
      expected_behavior: {
        type: Type.STRING,
        description: 'Clear description of expected behavior after implementing the change.',
      },
      acceptance_criteria: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Verifiable acceptance criteria.',
      },
      test_cases: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            description: { type: Type.STRING },
            input_or_scenario: { type: Type.STRING },
            expected_outcome: { type: Type.STRING },
          },
        },
        description: 'Concrete automated test cases to validate the implementation.',
      },
      estimated_complexity: {
        type: Type.STRING,
        description: 'Estimated time and scope, e.g. "2-3 hours / ~80 LOC across 2 files".',
      },
    },
  },
};

function verifyTaskEvidence(
  repoPath: string,
  task: GeneratedTaskPayload
): { valid: boolean; verifiedFiles: string[]; reason?: string } {
  if (!task.title || !task.problem_statement || !task.expected_behavior) {
    return { valid: false, verifiedFiles: [], reason: 'Missing required descriptive fields.' };
  }
  if (!Array.isArray(task.requirements) || task.requirements.length < 2) {
    return { valid: false, verifiedFiles: [], reason: 'Insufficient requirements.' };
  }
  if (!Array.isArray(task.acceptance_criteria) || task.acceptance_criteria.length < 2) {
    return { valid: false, verifiedFiles: [], reason: 'Insufficient acceptance criteria.' };
  }
  if (!Array.isArray(task.test_cases) || task.test_cases.length < 1) {
    return { valid: false, verifiedFiles: [], reason: 'No test cases provided.' };
  }

  const verifiedFiles: string[] = [];
  for (const rel of task.relevant_files || []) {
    try {
      const full = resolveInside(repoPath, rel);
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        verifiedFiles.push(rel);
      }
    } catch {
      // ignore invalid paths
    }
  }

  if (verifiedFiles.length === 0) {
    return {
      valid: false,
      verifiedFiles: [],
      reason: 'None of the cited relevant_files exist in the cloned repository.',
    };
  }

  return { valid: true, verifiedFiles };
}

export async function generateTasksForRepo(params: {
  repositoryId: string;
  count: number;
  difficulty: 'easy' | 'medium' | 'hard';
  area?: string;
}) {
  const db = getDb();
  const repo = db.prepare(`SELECT * FROM repositories WHERE id = ?`).get(params.repositoryId) as
    | {
        id: string;
        owner: string;
        name: string;
        url: string;
        selected_branch: string;
        selected_commit_sha: string;
        local_path: string;
        primary_language: string;
      }
    | undefined;

  if (!repo) {
    throw new Error('Repository not found.');
  }
  if (!fs.existsSync(repo.local_path)) {
    throw new Error('Repository is not cloned locally.');
  }

  const area = params.area || 'all';
  const count = Math.min(Math.max(Number(params.count) || 2, 1), 6);

  broadcastEvent({
    type: 'task_generate',
    entityId: repo.id,
    stage: 'preparing',
    progress: 15,
    status: 'running',
    message: `Preparing code context for ${repo.owner}/${repo.name} (${area})`,
  });

  let analysis = getLatestAnalysis(repo.id);
  if (!analysis) {
    analysis = await analyzeRepository(repo.id);
  }
  if (!analysis) {
    throw new Error('Repository analysis unavailable.');
  }

  const existingTitles = (
    db
      .prepare(`SELECT title FROM generated_tasks WHERE repository_id = ?`)
      .all(repo.id) as Array<{ title: string }>
  ).map((r) => r.title);

  const { sourceSnippets, testSnippets, candidateFiles } = collectSourceContext(
    repo.local_path,
    analysis,
    area
  );

  if (!sourceSnippets.trim()) {
    throw new Error(`No readable source files found in area "${area}".`);
  }

  const ai = getGeminiClient();

  broadcastEvent(
    {
      type: 'task_generate',
      entityId: repo.id,
      stage: 'calling_model',
      progress: 45,
      status: 'running',
      message: `Generating ${count} ${params.difficulty} engineering task(s) with Gemini`,
    },
    false
  );

  const prompt = `You are a principal software engineer designing reproducible, benchmark-grade software engineering coding tasks for the Harbor evaluation framework.

Repository: ${repo.owner}/${repo.name} (${repo.url})
Branch: ${repo.selected_branch}
Commit SHA: ${repo.selected_commit_sha}
Primary Language: ${repo.primary_language}
Selected Area: ${area}
Difficulty Level: ${params.difficulty}
Number of Tasks Requested: ${count}
Test Commands Detected: ${(analysis.test_commands as string[]).join(', ') || 'pytest / unit tests'}

Existing Task Titles (DO NOT duplicate or rephrase these):
${existingTitles.length > 0 ? existingTitles.map((t) => `- ${t}`).join('\n') : '(none yet)'}

Available Verified Source Files in this Area:
${candidateFiles.join('\n')}

Actual Source Code Snippets:
${sourceSnippets}

Actual Existing Test Snippets:
${testSnippets || '(No test excerpts captured)'}

Instructions:
1. Generate exactly ${count} distinct, realistic, non-trivial software engineering tasks suitable for difficulty "${params.difficulty}".
2. Every task MUST reference ONLY exact relative file paths that appear in the source code snippets or verified file list above.
3. Each task must solve a real engineering enhancement, bug fix, edge-case hardening, or feature addition directly grounded in the actual functions, classes, and behaviors visible in the code above.
4. Provide detailed requirements, expected behavior, verifiable acceptance criteria, and concrete automated test cases.`;

  let responseText = '[]';
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction:
          'You produce strict JSON arrays of grounded software engineering tasks. Never invent file paths or symbol names not present in the provided repository files.',
        responseMimeType: 'application/json',
        responseSchema: TASK_ARRAY_SCHEMA,
      },
    });
    responseText = (response.text ?? '[]').trim();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    broadcastEvent({
      type: 'task_generate',
      entityId: repo.id,
      stage: 'error',
      progress: 0,
      status: 'error',
      message: `AI task generation failed for ${repo.owner}/${repo.name}`,
      detail: message,
    });
    throw new Error(`Gemini API error: ${message}`);
  }

  let parsedTasks: GeneratedTaskPayload[] = [];
  try {
    parsedTasks = JSON.parse(responseText) as GeneratedTaskPayload[];
  } catch {
    throw new Error('Model returned malformed JSON while generating tasks.');
  }

  broadcastEvent(
    {
      type: 'task_generate',
      entityId: repo.id,
      stage: 'verifying',
      progress: 80,
      status: 'running',
      message: `Verifying repository evidence for ${parsedTasks.length} generated tasks`,
    },
    false
  );

  const savedTasks = [];
  const rejectedReasons: string[] = [];

  for (const item of parsedTasks) {
    const check = verifyTaskEvidence(repo.local_path, item);
    if (!check.valid) {
      rejectedReasons.push(`${item.title || 'Untitled'}: ${check.reason}`);
      continue;
    }

    const id = newId('tsk');
    const taskCode = `${repo.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${id.slice(-6)}`;
    const artifactDir = resolveInside(TASKS_DIR, taskCode);
    fs.mkdirSync(artifactDir, { recursive: true });
    const specPath = path.join(artifactDir, 'task_spec.json');
    const now = nowIso();

    const record = {
      id,
      repository_id: repo.id,
      task_code: taskCode,
      title: item.title.trim(),
      problem_statement: item.problem_statement.trim(),
      requirements: item.requirements,
      relevant_files: check.verifiedFiles,
      expected_behavior: item.expected_behavior.trim(),
      acceptance_criteria: item.acceptance_criteria,
      test_cases: item.test_cases,
      difficulty: params.difficulty,
      estimated_complexity: item.estimated_complexity || 'Medium',
      repo_url: repo.url,
      branch_name: repo.selected_branch,
      commit_sha: repo.selected_commit_sha,
      area,
      status: 'draft',
      evidence_verified: true,
      artifact_path: artifactDir,
      created_at: now,
      updated_at: now,
    };

    fs.writeFileSync(specPath, JSON.stringify(record, null, 2), 'utf-8');

    db.prepare(
      `INSERT INTO generated_tasks (
        id, repository_id, task_code, title, problem_statement, requirements_json,
        relevant_files_json, expected_behavior, acceptance_criteria_json, test_cases_json,
        difficulty, estimated_complexity, repo_url, branch_name, commit_sha, area,
        status, evidence_verified, artifact_path, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      record.id,
      record.repository_id,
      record.task_code,
      record.title,
      record.problem_statement,
      JSON.stringify(record.requirements),
      JSON.stringify(record.relevant_files),
      record.expected_behavior,
      JSON.stringify(record.acceptance_criteria),
      JSON.stringify(record.test_cases),
      record.difficulty,
      record.estimated_complexity,
      record.repo_url,
      record.branch_name,
      record.commit_sha,
      record.area,
      record.status,
      1,
      record.artifact_path,
      record.created_at,
      record.updated_at
    );

    savedTasks.push(record);
  }

  if (savedTasks.length === 0) {
    const errMsg = `No tasks passed repository evidence verification. ${rejectedReasons.join(' | ')}`;
    broadcastEvent({
      type: 'task_generate',
      entityId: repo.id,
      stage: 'failed_verification',
      progress: 0,
      status: 'error',
      message: errMsg,
    });
    throw new Error(errMsg);
  }

  broadcastEvent({
    type: 'task_generate',
    entityId: repo.id,
    stage: 'completed',
    progress: 100,
    status: 'completed',
    message: `Generated and verified ${savedTasks.length} task(s) for ${repo.owner}/${repo.name}`,
    detail: rejectedReasons.length > 0 ? `Filtered ${rejectedReasons.length} unverified candidate(s)` : undefined,
  });

  return savedTasks;
}

export async function regenerateSingleTask(taskId: string) {
  const db = getDb();
  const existing = db.prepare(`SELECT * FROM generated_tasks WHERE id = ?`).get(taskId) as
    | Record<string, string>
    | undefined;
  if (!existing) {
    throw new Error('Task not found.');
  }

  const generated = await generateTasksForRepo({
    repositoryId: existing.repository_id,
    count: 1,
    difficulty: (existing.difficulty as 'easy' | 'medium' | 'hard') || 'medium',
    area: existing.area || 'all',
  });

  const replacement = generated[0];
  db.prepare(`DELETE FROM generated_tasks WHERE id = ?`).run(taskId);
  return replacement;
}
