import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { ensureArtifactDirs, getSystemCapabilities } from './server/config.ts';
import { getDb, getDashboardStats, logActivity, nowIso } from './server/database.ts';
import { subscribeSse } from './server/events.ts';
import { checkoutRepositoryRef, connectRepository } from './server/gitService.ts';
import { analyzeRepository, getLatestAnalysis } from './server/analyzerService.ts';
import { generateTasksForRepo, regenerateSingleTask } from './server/aiService.ts';
import { generateReferenceSolution } from './server/solutionService.ts';
import {
  buildHarborPackage,
  createApprovedCollectionZip,
  createSinglePackageZip,
} from './server/harborService.ts';
import { runDockerValidation } from './server/dockerService.ts';

function formatTaskRow(row: Record<string, unknown>) {
  return {
    id: row.id,
    repository_id: row.repository_id,
    task_code: row.task_code,
    title: row.title,
    problem_statement: row.problem_statement,
    requirements: JSON.parse(String(row.requirements_json || '[]')),
    relevant_files: JSON.parse(String(row.relevant_files_json || '[]')),
    expected_behavior: row.expected_behavior,
    acceptance_criteria: JSON.parse(String(row.acceptance_criteria_json || '[]')),
    test_cases: JSON.parse(String(row.test_cases_json || '[]')),
    difficulty: row.difficulty,
    estimated_complexity: row.estimated_complexity,
    repo_url: row.repo_url,
    branch_name: row.branch_name,
    commit_sha: row.commit_sha,
    area: row.area,
    status: row.status,
    evidence_verified: Boolean(row.evidence_verified),
    artifact_path: row.artifact_path,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function startServer() {
  ensureArtifactDirs();
  getDb();

  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // Real-time SSE stream
  app.get('/api/events', (req, res) => {
    subscribeSse(res);
  });

  // System & tool availability
  app.get('/api/system/capabilities', async (_req, res) => {
    try {
      const caps = await getSystemCapabilities();
      res.json(caps);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to inspect system' });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: nowIso() });
  });

  // Dashboard stats from SQLite
  app.get('/api/dashboard', (_req, res) => {
    try {
      res.json(getDashboardStats());
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load dashboard' });
    }
  });

  app.get('/api/activity', (_req, res) => {
    const db = getDb();
    const rows = db.prepare(`SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 50`).all();
    res.json({ activity: rows });
  });

  // Repositories
  app.get('/api/repositories', (_req, res) => {
    const db = getDb();
    const repos = db.prepare(`SELECT * FROM repositories ORDER BY updated_at DESC`).all();
    res.json({ repositories: repos });
  });

  app.post('/api/repositories/connect', async (req, res) => {
    try {
      const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      if (!url) {
        res.status(400).json({ error: 'Repository URL is required.' });
        return;
      }
      const result = await connectRepository(url);
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to connect repository' });
    }
  });

  app.post('/api/repositories/:id/checkout', async (req, res) => {
    try {
      const branch = typeof req.body?.branch === 'string' ? req.body.branch.trim() : '';
      const commitSha =
        typeof req.body?.commit_sha === 'string' && req.body.commit_sha.trim()
          ? req.body.commit_sha.trim()
          : undefined;
      if (!branch) {
        res.status(400).json({ error: 'Branch name is required.' });
        return;
      }
      const result = await checkoutRepositoryRef(req.params.id, branch, commitSha);
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Checkout failed' });
    }
  });

  app.get('/api/repositories/:id/commits', (req, res) => {
    const db = getDb();
    const commits = db
      .prepare(`SELECT * FROM repository_commits WHERE repository_id = ? ORDER BY committed_at DESC`)
      .all(req.params.id);
    res.json({ commits });
  });

  app.delete('/api/repositories/:id', (req, res) => {
    const db = getDb();
    const repo = db.prepare(`SELECT * FROM repositories WHERE id = ?`).get(req.params.id) as
      | { id: string; owner: string; name: string; local_path: string }
      | undefined;
    if (!repo) {
      res.status(404).json({ error: 'Repository not found.' });
      return;
    }
    db.prepare(`DELETE FROM repositories WHERE id = ?`).run(req.params.id);
    if (repo.local_path && fs.existsSync(repo.local_path)) {
      fs.rmSync(repo.local_path, { recursive: true, force: true });
    }
    logActivity('repository', `Removed repository ${repo.owner}/${repo.name}`, { level: 'info' });
    res.json({ deleted: true });
  });

  // Repository Analyzer
  app.post('/api/repositories/:id/analyze', async (req, res) => {
    try {
      const analysis = await analyzeRepository(req.params.id);
      res.json({ analysis });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Analysis failed' });
    }
  });

  app.get('/api/repositories/:id/analysis', (req, res) => {
    const analysis = getLatestAnalysis(req.params.id);
    res.json({ analysis });
  });

  // AI Task Generator & Task Management
  app.post('/api/tasks/generate', async (req, res) => {
    try {
      const repositoryId = typeof req.body?.repository_id === 'string' ? req.body.repository_id : '';
      const count = Number(req.body?.count) || 2;
      const difficulty = ['easy', 'medium', 'hard'].includes(req.body?.difficulty)
        ? (req.body.difficulty as 'easy' | 'medium' | 'hard')
        : 'medium';
      const area = typeof req.body?.area === 'string' ? req.body.area : 'all';

      if (!repositoryId) {
        res.status(400).json({ error: 'repository_id is required.' });
        return;
      }

      const tasks = await generateTasksForRepo({ repositoryId, count, difficulty, area });
      res.json({ tasks });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Task generation failed' });
    }
  });

  app.post('/api/tasks/:id/regenerate', async (req, res) => {
    try {
      const task = await regenerateSingleTask(req.params.id);
      res.json({ task });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Task regeneration failed' });
    }
  });

  app.get('/api/tasks', (req, res) => {
    const db = getDb();
    const rows = db
      .prepare(`SELECT * FROM generated_tasks ORDER BY created_at DESC`)
      .all() as Array<Record<string, unknown>>;

    const tasks = rows.map((row) => {
      const formatted = formatTaskRow(row);
      const sol = db
        .prepare(`SELECT id, status, tests_executed, tests_passed, created_at FROM reference_solutions WHERE task_id = ? ORDER BY created_at DESC LIMIT 1`)
        .get(formatted.id as string) as Record<string, unknown> | undefined;
      const pkg = db
        .prepare(`SELECT id, status, schema_valid, cli_validated, created_at FROM harbor_packages WHERE task_id = ? ORDER BY created_at DESC LIMIT 1`)
        .get(formatted.id as string) as Record<string, unknown> | undefined;
      const dvr = db
        .prepare(`SELECT id, build_status, test_status, exit_code, execution_time_ms, created_at FROM docker_validation_results WHERE task_id = ? ORDER BY created_at DESC LIMIT 1`)
        .get(formatted.id as string) as Record<string, unknown> | undefined;
      return {
        ...formatted,
        latest_solution: sol || null,
        latest_package: pkg || null,
        latest_docker_validation: dvr || null,
      };
    });

    // Optional filtering on query params
    const search = typeof req.query.q === 'string' ? req.query.q.toLowerCase().trim() : '';
    const difficulty = typeof req.query.difficulty === 'string' ? req.query.difficulty : '';
    const status = typeof req.query.status === 'string' ? req.query.status : '';

    const filtered = tasks.filter((t) => {
      if (difficulty && difficulty !== 'all' && t.difficulty !== difficulty) return false;
      if (status && status !== 'all' && t.status !== status) return false;
      if (search) {
        const hay = `${t.title} ${t.task_code} ${t.repo_url} ${t.problem_statement}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    res.json({ tasks: filtered });
  });

  app.get('/api/tasks/:id', (req, res) => {
    const db = getDb();
    const row = db.prepare(`SELECT * FROM generated_tasks WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    const solution = db
      .prepare(`SELECT * FROM reference_solutions WHERE task_id = ? ORDER BY created_at DESC LIMIT 1`)
      .get(req.params.id) as Record<string, unknown> | undefined;
    const pkg = db
      .prepare(`SELECT * FROM harbor_packages WHERE task_id = ? ORDER BY created_at DESC LIMIT 1`)
      .get(req.params.id) as Record<string, unknown> | undefined;
    const validations = db
      .prepare(`SELECT * FROM docker_validation_results WHERE task_id = ? ORDER BY created_at DESC`)
      .all(req.params.id);

    res.json({
      task: formatTaskRow(row),
      solution: solution
        ? {
            ...solution,
            modified_files: JSON.parse(String(solution.modified_files_json || '[]')),
            criteria_evaluation: JSON.parse(String(solution.criteria_evaluation_json || '[]')),
            tests_executed: Boolean(solution.tests_executed),
            tests_passed: Boolean(solution.tests_passed),
          }
        : null,
      harbor_package: pkg
        ? {
            ...pkg,
            files: JSON.parse(String(pkg.files_json || '[]')),
            cli_available: Boolean(pkg.cli_available),
            schema_valid: Boolean(pkg.schema_valid),
            cli_validated: Boolean(pkg.cli_validated),
          }
        : null,
      docker_validations: validations,
    });
  });

  app.patch('/api/tasks/:id', (req, res) => {
    const db = getDb();
    const existing = db.prepare(`SELECT * FROM generated_tasks WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }

    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : String(existing.title);
    const problemStatement =
      typeof req.body?.problem_statement === 'string'
        ? req.body.problem_statement.trim()
        : String(existing.problem_statement);
    const expectedBehavior =
      typeof req.body?.expected_behavior === 'string'
        ? req.body.expected_behavior.trim()
        : String(existing.expected_behavior);
    const difficulty = ['easy', 'medium', 'hard'].includes(req.body?.difficulty)
      ? req.body.difficulty
      : String(existing.difficulty);
    const requirements = Array.isArray(req.body?.requirements)
      ? JSON.stringify(req.body.requirements)
      : String(existing.requirements_json);
    const acceptanceCriteria = Array.isArray(req.body?.acceptance_criteria)
      ? JSON.stringify(req.body.acceptance_criteria)
      : String(existing.acceptance_criteria_json);

    if (!title || !problemStatement) {
      res.status(400).json({ error: 'Title and problem statement cannot be empty.' });
      return;
    }

    db.prepare(
      `UPDATE generated_tasks SET title = ?, problem_statement = ?, expected_behavior = ?, difficulty = ?, requirements_json = ?, acceptance_criteria_json = ?, updated_at = ? WHERE id = ?`
    ).run(
      title,
      problemStatement,
      expectedBehavior,
      difficulty,
      requirements,
      acceptanceCriteria,
      nowIso(),
      req.params.id
    );

    const updated = db.prepare(`SELECT * FROM generated_tasks WHERE id = ?`).get(req.params.id) as Record<
      string,
      unknown
    >;
    logActivity('task', `Updated task "${title}"`, { entityId: req.params.id, level: 'info' });
    res.json({ task: formatTaskRow(updated) });
  });

  app.post('/api/tasks/:id/approve', (req, res) => {
    const db = getDb();
    const row = db.prepare(`SELECT * FROM generated_tasks WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    db.prepare(`UPDATE generated_tasks SET status = 'approved', updated_at = ? WHERE id = ?`).run(
      nowIso(),
      req.params.id
    );
    logActivity('task', `Approved task "${row.title}"`, { entityId: req.params.id, level: 'success' });
    const updated = db.prepare(`SELECT * FROM generated_tasks WHERE id = ?`).get(req.params.id) as Record<
      string,
      unknown
    >;
    res.json({ task: formatTaskRow(updated) });
  });

  app.post('/api/tasks/:id/reject', (req, res) => {
    const db = getDb();
    const row = db.prepare(`SELECT * FROM generated_tasks WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    db.prepare(`UPDATE generated_tasks SET status = 'rejected', updated_at = ? WHERE id = ?`).run(
      nowIso(),
      req.params.id
    );
    logActivity('task', `Rejected task "${row.title}"`, { entityId: req.params.id, level: 'warning' });
    const updated = db.prepare(`SELECT * FROM generated_tasks WHERE id = ?`).get(req.params.id) as Record<
      string,
      unknown
    >;
    res.json({ task: formatTaskRow(updated) });
  });

  app.delete('/api/tasks/:id', (req, res) => {
    const db = getDb();
    const row = db.prepare(`SELECT * FROM generated_tasks WHERE id = ?`).get(req.params.id) as
      | { id: string; title: string; artifact_path: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    db.prepare(`DELETE FROM generated_tasks WHERE id = ?`).run(req.params.id);
    if (row.artifact_path && fs.existsSync(row.artifact_path)) {
      fs.rmSync(row.artifact_path, { recursive: true, force: true });
    }
    logActivity('task', `Deleted task "${row.title}"`, { level: 'info' });
    res.json({ deleted: true });
  });

  // Reference Solution Generator
  app.post('/api/tasks/:id/solution', async (req, res) => {
    try {
      const solution = await generateReferenceSolution(req.params.id);
      res.json({ solution });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Solution generation failed' });
    }
  });

  app.get('/api/tasks/:id/solution', (req, res) => {
    const db = getDb();
    const row = db
      .prepare(`SELECT * FROM reference_solutions WHERE task_id = ? ORDER BY created_at DESC LIMIT 1`)
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.json({ solution: null });
      return;
    }
    res.json({
      solution: {
        ...row,
        modified_files: JSON.parse(String(row.modified_files_json || '[]')),
        criteria_evaluation: JSON.parse(String(row.criteria_evaluation_json || '[]')),
        tests_executed: Boolean(row.tests_executed),
        tests_passed: Boolean(row.tests_passed),
      },
    });
  });

  // Harbor Package Builder
  app.post('/api/tasks/:id/harbor', async (req, res) => {
    try {
      const pkg = await buildHarborPackage(req.params.id);
      res.json({ harbor_package: pkg });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Harbor packaging failed' });
    }
  });

  app.get('/api/tasks/:id/harbor', (req, res) => {
    const db = getDb();
    const row = db
      .prepare(`SELECT * FROM harbor_packages WHERE task_id = ? ORDER BY created_at DESC LIMIT 1`)
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.json({ harbor_package: null });
      return;
    }
    res.json({
      harbor_package: {
        ...row,
        files: JSON.parse(String(row.files_json || '[]')),
        cli_available: Boolean(row.cli_available),
        schema_valid: Boolean(row.schema_valid),
        cli_validated: Boolean(row.cli_validated),
      },
    });
  });

  // Docker Validator
  app.post('/api/tasks/:id/docker-validate', async (req, res) => {
    try {
      const result = await runDockerValidation(req.params.id);
      res.json({ validation: result });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Docker validation failed' });
    }
  });

  app.get('/api/tasks/:id/docker-validations', (req, res) => {
    const db = getDb();
    const rows = db
      .prepare(`SELECT * FROM docker_validation_results WHERE task_id = ? ORDER BY created_at DESC`)
      .all(req.params.id);
    res.json({ validations: rows });
  });

  // Package ZIP downloads
  app.get('/api/packages/export-approved', async (_req, res) => {
    try {
      const { filename, buffer } = await createApprovedCollectionZip();
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Export failed' });
    }
  });

  app.get('/api/packages/:taskId/download', async (req, res) => {
    try {
      const { filename, buffer } = await createSinglePackageZip(req.params.taskId);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Download failed' });
    }
  });

  // Vite / Static Frontend
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve('dist'));
  if (isProd) {
    app.use(express.static(path.resolve('dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve('dist/index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Visual Task Factory server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
