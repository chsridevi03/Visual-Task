import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { DB_PATH, ensureArtifactDirs } from './config.ts';

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }
  ensureArtifactDirs();
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS repositories (
      id TEXT PRIMARY KEY,
      url TEXT NOT NULL UNIQUE,
      owner TEXT NOT NULL,
      name TEXT NOT NULL,
      default_branch TEXT NOT NULL DEFAULT 'main',
      selected_branch TEXT NOT NULL DEFAULT 'main',
      selected_commit_sha TEXT NOT NULL DEFAULT '',
      local_path TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'cloning',
      error_message TEXT,
      description TEXT DEFAULT '',
      stars INTEGER DEFAULT 0,
      primary_language TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS repository_commits (
      id TEXT PRIMARY KEY,
      repository_id TEXT NOT NULL,
      branch TEXT NOT NULL,
      commit_sha TEXT NOT NULL,
      short_sha TEXT NOT NULL,
      author_name TEXT NOT NULL,
      author_email TEXT DEFAULT '',
      message TEXT NOT NULL,
      committed_at TEXT NOT NULL,
      FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS analysis_results (
      id TEXT PRIMARY KEY,
      repository_id TEXT NOT NULL,
      commit_sha TEXT NOT NULL,
      languages_json TEXT NOT NULL,
      structure_json TEXT NOT NULL,
      important_files_json TEXT NOT NULL,
      symbols_json TEXT NOT NULL,
      tests_json TEXT NOT NULL,
      dependencies_json TEXT NOT NULL,
      build_commands_json TEXT NOT NULL,
      test_commands_json TEXT NOT NULL,
      areas_json TEXT NOT NULL,
      opportunities_json TEXT NOT NULL,
      readme_excerpt TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS generated_tasks (
      id TEXT PRIMARY KEY,
      repository_id TEXT NOT NULL,
      task_code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      problem_statement TEXT NOT NULL,
      requirements_json TEXT NOT NULL,
      relevant_files_json TEXT NOT NULL,
      expected_behavior TEXT NOT NULL,
      acceptance_criteria_json TEXT NOT NULL,
      test_cases_json TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      estimated_complexity TEXT NOT NULL,
      repo_url TEXT NOT NULL,
      branch_name TEXT NOT NULL,
      commit_sha TEXT NOT NULL,
      area TEXT NOT NULL DEFAULT 'all',
      status TEXT NOT NULL DEFAULT 'draft',
      evidence_verified INTEGER NOT NULL DEFAULT 0,
      artifact_path TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS reference_solutions (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      branch_name TEXT NOT NULL,
      patch_content TEXT NOT NULL,
      patch_path TEXT NOT NULL,
      modified_files_json TEXT NOT NULL,
      test_command TEXT NOT NULL,
      test_output TEXT NOT NULL,
      test_exit_code INTEGER,
      tests_executed INTEGER NOT NULL DEFAULT 0,
      tests_passed INTEGER NOT NULL DEFAULT 0,
      criteria_evaluation_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      error_message TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES generated_tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS harbor_packages (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      package_dir TEXT NOT NULL,
      harbor_version_detected TEXT,
      cli_available INTEGER NOT NULL DEFAULT 0,
      schema_valid INTEGER NOT NULL DEFAULT 0,
      cli_validated INTEGER NOT NULL DEFAULT 0,
      validation_output TEXT NOT NULL,
      files_json TEXT NOT NULL,
      task_toml_content TEXT NOT NULL,
      instruction_md_content TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'created',
      created_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES generated_tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS docker_validation_results (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      package_id TEXT,
      image_tag TEXT NOT NULL,
      build_status TEXT NOT NULL,
      container_status TEXT NOT NULL,
      test_status TEXT NOT NULL,
      exit_code INTEGER,
      execution_time_ms INTEGER DEFAULT 0,
      logs TEXT NOT NULL,
      log_path TEXT NOT NULL,
      error_message TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES generated_tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      level TEXT NOT NULL DEFAULT 'info',
      message TEXT NOT NULL,
      detail TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);

  dbInstance = db;
  return db;
}

export function newId(prefix = ''): string {
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return prefix ? `${prefix}_${id}` : id;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function logActivity(
  category: string,
  message: string,
  options?: { entityId?: string; level?: 'info' | 'success' | 'warning' | 'error'; detail?: string }
): {
  id: string;
  category: string;
  entity_id: string;
  level: string;
  message: string;
  detail: string;
  created_at: string;
} {
  const db = getDb();
  const entry = {
    id: newId('act'),
    category,
    entity_id: options?.entityId || '',
    level: options?.level || 'info',
    message,
    detail: options?.detail || '',
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO activity_logs (id, category, entity_id, level, message, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(entry.id, entry.category, entry.entity_id, entry.level, entry.message, entry.detail, entry.created_at);
  return entry;
}

export function getDashboardStats() {
  const db = getDb();
  const totalRepos = (db.prepare(`SELECT COUNT(*) as c FROM repositories`).get() as { c: number }).c;
  const readyRepos = (db.prepare(`SELECT COUNT(*) as c FROM repositories WHERE status = 'ready'`).get() as { c: number }).c;
  const totalTasks = (db.prepare(`SELECT COUNT(*) as c FROM generated_tasks`).get() as { c: number }).c;
  const approvedTasks = (db.prepare(`SELECT COUNT(*) as c FROM generated_tasks WHERE status = 'approved'`).get() as { c: number }).c;
  const totalPackages = (db.prepare(`SELECT COUNT(*) as c FROM harbor_packages`).get() as { c: number }).c;

  // Successful / Failed validations combine Docker validation results and executed solution test runs
  const dockerPassed = (
    db.prepare(`SELECT COUNT(*) as c FROM docker_validation_results WHERE test_status = 'passed'`).get() as { c: number }
  ).c;
  const dockerFailed = (
    db.prepare(
      `SELECT COUNT(*) as c FROM docker_validation_results WHERE test_status = 'failed' OR build_status = 'failed'`
    ).get() as { c: number }
  ).c;
  const dockerUnavailable = (
    db.prepare(`SELECT COUNT(*) as c FROM docker_validation_results WHERE build_status = 'unavailable'`).get() as {
      c: number;
    }
  ).c;

  const solPassed = (
    db.prepare(`SELECT COUNT(*) as c FROM reference_solutions WHERE tests_executed = 1 AND tests_passed = 1`).get() as {
      c: number;
    }
  ).c;
  const solFailed = (
    db.prepare(`SELECT COUNT(*) as c FROM reference_solutions WHERE tests_executed = 1 AND tests_passed = 0`).get() as {
      c: number;
    }
  ).c;

  const tasksByDifficulty = db
    .prepare(`SELECT difficulty, COUNT(*) as count FROM generated_tasks GROUP BY difficulty`)
    .all() as Array<{ difficulty: string; count: number }>;

  const tasksByStatus = db
    .prepare(`SELECT status, COUNT(*) as count FROM generated_tasks GROUP BY status`)
    .all() as Array<{ status: string; count: number }>;

  const recentActivity = db
    .prepare(`SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 20`)
    .all();

  const repositories = db
    .prepare(`SELECT id, owner, name, url, selected_branch, selected_commit_sha, status, primary_language, updated_at FROM repositories ORDER BY updated_at DESC`)
    .all();

  return {
    totalRepositories: totalRepos,
    readyRepositories: readyRepos,
    totalTasksGenerated: totalTasks,
    approvedTasks,
    totalHarborPackages: totalPackages,
    successfulValidations: dockerPassed + solPassed,
    failedValidations: dockerFailed + solFailed,
    unavailableValidations: dockerUnavailable,
    tasksByDifficulty,
    tasksByStatus,
    recentActivity,
    repositories,
  };
}
