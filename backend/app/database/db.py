"""SQLite database initialization and connection helper for FastAPI backend."""

import sqlite3
from contextlib import contextmanager
from backend.app.core.config import settings


def init_db() -> None:
    with sqlite3.connect(settings.database_path) as conn:
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.executescript(
            """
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
            """
        )


@contextmanager
def get_db():
    conn = sqlite3.connect(settings.database_path)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()
