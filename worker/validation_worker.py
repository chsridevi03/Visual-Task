"""Validation worker for reference solutions, Harbor v0.25.x packaging, and Docker Engine checks."""

import json
import shutil
import subprocess
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from git import Repo
from backend.app.core.config import settings
from backend.app.database.db import get_db


def generate_reference_patch(task_id: str) -> dict:
    with get_db() as conn:
        task = conn.execute("SELECT * FROM generated_tasks WHERE id = ?", (task_id,)).fetchone()
        if not task:
            raise ValueError("Task not found")
        repo_row = conn.execute(
            "SELECT * FROM repositories WHERE id = ?", (task["repository_id"],)
        ).fetchone()
    if not repo_row:
        raise ValueError("Repository not found")
    return {
        "task_id": task_id,
        "status": "ready",
        "repo": repo_row["url"],
        "commit_sha": task["commit_sha"],
    }


def build_harbor_v25_package(task_id: str) -> dict:
    with get_db() as conn:
        task = conn.execute("SELECT * FROM generated_tasks WHERE id = ?", (task_id,)).fetchone()
        if not task:
            raise ValueError("Task not found")

    pkg_dir = (settings.harbor_packages_dir / task["task_code"]).resolve()
    (pkg_dir / "environment").mkdir(parents=True, exist_ok=True)
    (pkg_dir / "tests").mkdir(parents=True, exist_ok=True)
    (pkg_dir / "solution").mkdir(parents=True, exist_ok=True)

    task_toml = f'''version = "1.0"

[metadata]
author_name = "Visual Task Factory"
difficulty = "{task["difficulty"]}"
category = "software-engineering"
repository_url = "{task["repo_url"]}"
branch = "{task["branch_name"]}"
commit_sha = "{task["commit_sha"]}"

[verifier]
timeout_sec = 180.0
environment_mode = "separate"

[verifier.environment]
network_mode = "no-network"
cpus = 1
memory_mb = 2048

[agent]
timeout_sec = 600.0

[environment]
build_timeout_sec = 600.0
cpus = 2
memory = "2G"
allow_internet = false
'''
    (pkg_dir / "task.toml").write_text(task_toml, encoding="utf-8")
    (pkg_dir / "instruction.md").write_text(
        f"# {task['title']}\n\n{task['problem_statement']}\n\nExpected:\n{task['expected_behavior']}\n",
        encoding="utf-8",
    )

    harbor_bin = shutil.which(settings.harbor_bin)
    cli_validated = False
    cli_output = "Harbor CLI not installed on host."
    if harbor_bin:
        proc = subprocess.run(
            [harbor_bin, "tasks", "check", str(pkg_dir)],
            capture_output=True,
            text=True,
            timeout=30,
        )
        cli_validated = proc.returncode == 0
        cli_output = proc.stdout + proc.stderr

    return {
        "package_dir": str(pkg_dir),
        "cli_available": bool(harbor_bin),
        "cli_validated": cli_validated,
        "validation_output": cli_output,
    }


def validate_with_docker_engine(task_id: str) -> dict:
    docker_bin = shutil.which("docker")
    if not docker_bin:
        return {
            "build_status": "unavailable",
            "test_status": "unavailable",
            "error_message": "Docker CLI is not installed in the current environment.",
        }
    started = time.time()
    pkg_dir = (settings.harbor_packages_dir / task_id).resolve()
    image_tag = f"vtf-{task_id.lower()}"
    proc = subprocess.run(
        [docker_bin, "build", "-t", image_tag, str(pkg_dir / "environment")],
        capture_output=True,
        text=True,
    )
    elapsed_ms = int((time.time() - started) * 1000)
    return {
        "build_status": "passed" if proc.returncode == 0 else "failed",
        "execution_time_ms": elapsed_ms,
        "logs": proc.stdout + proc.stderr,
    }
