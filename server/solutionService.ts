import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { GoogleGenAI, Type } from '@google/genai';
import { TASKS_DIR, WORKTREES_DIR, resolveInside } from './config.ts';
import { getDb, newId, nowIso } from './database.ts';
import { broadcastEvent } from './events.ts';
import { getLatestAnalysis } from './analyzerService.ts';

const execFileAsync = promisify(execFile);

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

const SOLUTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: { type: Type.STRING, description: 'Technical summary of the proposed solution.' },
    file_changes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          path: { type: Type.STRING, description: 'Relative path inside the repository.' },
          action: { type: Type.STRING, description: 'modify or create' },
          content: { type: Type.STRING, description: 'Full updated file contents.' },
        },
      },
    },
    criteria_assessment: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          criterion: { type: Type.STRING },
          addressed: { type: Type.BOOLEAN },
          notes: { type: Type.STRING },
        },
      },
    },
  },
};

async function runTestsInWorktree(
  worktreePath: string,
  primaryLanguage: string,
  detectedCommands: string[]
): Promise<{
  executed: boolean;
  passed: boolean;
  exitCode: number | null;
  command: string;
  output: string;
}> {
  const lang = primaryLanguage.toLowerCase();

  // Pick a real executable test runner available on the host
  if (lang === 'python' || fs.existsSync(path.join(worktreePath, 'pyproject.toml'))) {
    // Check if pytest is available in python3
    try {
      await execFileAsync('python3', ['-m', 'pytest', '--version'], { timeout: 5000 });
      try {
        const { stdout, stderr } = await execFileAsync(
          'python3',
          ['-m', 'pytest', '-q', '--maxfail=3'],
          { cwd: worktreePath, timeout: 60000, maxBuffer: 5 * 1024 * 1024 }
        );
        return {
          executed: true,
          passed: true,
          exitCode: 0,
          command: 'python3 -m pytest -q --maxfail=3',
          output: `${stdout}\n${stderr}`.trim(),
        };
      } catch (err: unknown) {
        const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
        return {
          executed: true,
          passed: false,
          exitCode: typeof e.code === 'number' ? e.code : 1,
          command: 'python3 -m pytest -q --maxfail=3',
          output: `${e.stdout || ''}\n${e.stderr || ''}\n${e.message || ''}`.trim(),
        };
      }
    } catch {
      // Try unittest discovery if stdlib-only
      return {
        executed: false,
        passed: false,
        exitCode: null,
        command: detectedCommands[0] || 'pytest',
        output:
          'pytest is not installed in the sandbox Python environment. Solution patch was generated and saved in git worktree; run validation inside Docker or local venv with pytest installed.',
      };
    }
  }

  if (lang === 'typescript' || lang === 'javascript' || fs.existsSync(path.join(worktreePath, 'package.json'))) {
    const hasNodeModules = fs.existsSync(path.join(worktreePath, 'node_modules'));
    if (!hasNodeModules) {
      return {
        executed: false,
        passed: false,
        exitCode: null,
        command: detectedCommands[0] || 'npm test',
        output:
          'Repository dependencies (node_modules) are not installed inside the bare worktree. Use Docker Validator or install dependencies locally to execute the Node/TypeScript test suite.',
      };
    }
    try {
      const { stdout, stderr } = await execFileAsync('npm', ['test'], {
        cwd: worktreePath,
        timeout: 60000,
      });
      return {
        executed: true,
        passed: true,
        exitCode: 0,
        command: 'npm test',
        output: `${stdout}\n${stderr}`.trim(),
      };
    } catch (err: unknown) {
      const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
      return {
        executed: true,
        passed: false,
        exitCode: typeof e.code === 'number' ? e.code : 1,
        command: 'npm test',
        output: `${e.stdout || ''}\n${e.stderr || ''}\n${e.message || ''}`.trim(),
      };
    }
  }

  return {
    executed: false,
    passed: false,
    exitCode: null,
    command: detectedCommands[0] || 'ctest',
    output: `Local test runner for ${primaryLanguage || 'this project'} is not configured on the host. Use Docker Validator for containerized build & test execution.`,
  };
}

export async function generateReferenceSolution(taskId: string) {
  const db = getDb();
  const task = db.prepare(`SELECT * FROM generated_tasks WHERE id = ?`).get(taskId) as
    | Record<string, string>
    | undefined;
  if (!task) {
    throw new Error('Task not found.');
  }

  const repo = db.prepare(`SELECT * FROM repositories WHERE id = ?`).get(task.repository_id) as
    | {
        id: string;
        owner: string;
        name: string;
        local_path: string;
        primary_language: string;
      }
    | undefined;
  if (!repo || !fs.existsSync(repo.local_path)) {
    throw new Error('Cloned repository directory not found.');
  }

  const relevantFiles: string[] = JSON.parse(task.relevant_files_json);
  const requirements: string[] = JSON.parse(task.requirements_json);
  const acceptanceCriteria: string[] = JSON.parse(task.acceptance_criteria_json);
  const testCases = JSON.parse(task.test_cases_json);
  const analysis = getLatestAnalysis(repo.id);

  broadcastEvent({
    type: 'solution_generate',
    entityId: taskId,
    stage: 'worktree',
    progress: 15,
    status: 'running',
    message: `Creating isolated git worktree for ${task.task_code}`,
  });

  const worktreeName = `wt-${task.task_code}-${Date.now()}`;
  const worktreePath = resolveInside(WORKTREES_DIR, worktreeName);
  const branchName = `vtf-solution/${task.task_code}-${Date.now().toString().slice(-5)}`;

  try {
    await execFileAsync(
      'git',
      ['worktree', 'add', '-b', branchName, worktreePath, task.commit_sha],
      { cwd: repo.local_path, timeout: 30000 }
    );

    let fileContents = '';
    for (const rel of relevantFiles.slice(0, 5)) {
      try {
        const full = resolveInside(worktreePath, rel);
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
          fileContents += `\n--- FILE: ${rel} ---\n${fs.readFileSync(full, 'utf-8').slice(0, 12000)}\n`;
        }
      } catch {
        // skip
      }
    }

    const existingTests: string[] = (analysis?.tests || []).slice(0, 2);
    for (const rel of existingTests) {
      try {
        const full = resolveInside(worktreePath, rel);
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
          fileContents += `\n--- EXISTING TEST: ${rel} ---\n${fs.readFileSync(full, 'utf-8').slice(0, 6000)}\n`;
        }
      } catch {
        // skip
      }
    }

    broadcastEvent(
      {
        type: 'solution_generate',
        entityId: taskId,
        stage: 'generating_patch',
        progress: 45,
        status: 'running',
        message: `Generating reference implementation and tests with Gemini`,
      },
      false
    );

    const ai = getGeminiClient();
    const prompt = `You are a senior software engineer implementing a complete, clean reference solution for the following engineering task.

Task Title: ${task.title}
Repository: ${repo.owner}/${repo.name} (Commit: ${task.commit_sha})
Problem Statement:
${task.problem_statement}

Requirements:
${requirements.map((r, i) => `${i + 1}. ${r}`).join('\n')}

Expected Behavior:
${task.expected_behavior}

Acceptance Criteria:
${acceptanceCriteria.map((c, i) => `${i + 1}. ${c}`).join('\n')}

Planned Test Cases:
${JSON.stringify(testCases, null, 2)}

Current File Contents from Worktree:
${fileContents}

Return full, valid file contents for each modified or created source/test file. Keep edits minimal, idiomatic, and backwards-compatible.`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction:
          'Generate clean, runnable source code and test updates. Output complete file contents in valid JSON matching the schema.',
        responseMimeType: 'application/json',
        responseSchema: SOLUTION_SCHEMA,
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      summary?: string;
      file_changes?: Array<{ path: string; action: string; content: string }>;
      criteria_assessment?: Array<{ criterion: string; addressed: boolean; notes: string }>;
    };

    const modifiedFiles: string[] = [];
    for (const change of parsed.file_changes || []) {
      if (!change.path || typeof change.content !== 'string') continue;
      const targetFile = resolveInside(worktreePath, change.path);
      fs.mkdirSync(path.dirname(targetFile), { recursive: true });
      fs.writeFileSync(targetFile, change.content, 'utf-8');
      modifiedFiles.push(change.path);
    }

    if (modifiedFiles.length === 0) {
      throw new Error('Model did not produce any valid file changes.');
    }

    await execFileAsync('git', ['add', '-A'], { cwd: worktreePath });
    const { stdout: diffStdout } = await execFileAsync('git', ['diff', '--cached'], {
      cwd: worktreePath,
      maxBuffer: 5 * 1024 * 1024,
    });

    const taskArtifactDir = resolveInside(TASKS_DIR, task.task_code);
    fs.mkdirSync(taskArtifactDir, { recursive: true });
    const patchPath = path.join(taskArtifactDir, 'solution.patch');
    fs.writeFileSync(patchPath, diffStdout, 'utf-8');

    broadcastEvent(
      {
        type: 'solution_generate',
        entityId: taskId,
        stage: 'running_tests',
        progress: 75,
        status: 'running',
        message: `Executing verification tests in isolated worktree`,
      },
      false
    );

    const testResult = await runTestsInWorktree(
      worktreePath,
      repo.primary_language || '',
      analysis?.test_commands || []
    );

    const status = !testResult.executed
      ? 'patch_ready_tests_not_run'
      : testResult.passed
      ? 'passed'
      : 'failed';

    const solutionId = newId('sol');
    const createdAt = nowIso();

    db.prepare(`DELETE FROM reference_solutions WHERE task_id = ?`).run(taskId);
    db.prepare(
      `INSERT INTO reference_solutions (
        id, task_id, branch_name, patch_content, patch_path, modified_files_json,
        test_command, test_output, test_exit_code, tests_executed, tests_passed,
        criteria_evaluation_json, status, error_message, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      solutionId,
      taskId,
      branchName,
      diffStdout,
      patchPath,
      JSON.stringify(modifiedFiles),
      testResult.command,
      testResult.output,
      testResult.exitCode,
      testResult.executed ? 1 : 0,
      testResult.passed ? 1 : 0,
      JSON.stringify(parsed.criteria_assessment || []),
      status,
      testResult.executed && !testResult.passed ? 'Test suite failed' : null,
      createdAt
    );

    broadcastEvent({
      type: 'solution_generate',
      entityId: taskId,
      stage: 'completed',
      progress: 100,
      status: testResult.executed ? (testResult.passed ? 'completed' : 'warning') : 'warning',
      message:
        status === 'passed'
          ? `Reference solution generated and tests passed for ${task.task_code}`
          : status === 'failed'
          ? `Reference solution generated, but tests exited with code ${testResult.exitCode}`
          : `Reference patch saved (${modifiedFiles.length} files); host test runner unavailable`,
    });

    return {
      id: solutionId,
      task_id: taskId,
      branch_name: branchName,
      patch_content: diffStdout,
      patch_path: patchPath,
      modified_files: modifiedFiles,
      test_command: testResult.command,
      test_output: testResult.output,
      test_exit_code: testResult.exitCode,
      tests_executed: testResult.executed,
      tests_passed: testResult.passed,
      criteria_evaluation: parsed.criteria_assessment || [],
      status,
      created_at: createdAt,
    };
  } finally {
    // Always clean up temporary worktree and branch
    try {
      await execFileAsync('git', ['worktree', 'remove', '--force', worktreePath], {
        cwd: repo.local_path,
      });
    } catch {
      if (fs.existsSync(worktreePath)) {
        fs.rmSync(worktreePath, { recursive: true, force: true });
      }
    }
    try {
      await execFileAsync('git', ['branch', '-D', branchName], { cwd: repo.local_path });
    } catch {
      // ignore if branch wasn't created
    }
  }
}
