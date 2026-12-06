"""FastAPI REST API routes for Visual Task Factory."""

import shutil
import subprocess
from fastapi import APIRouter, HTTPException
from backend.app.core.config import settings
from backend.app.database.db import get_db
from backend.app.schemas.task_schemas import (
    CheckoutRefRequest,
    ConnectRepoRequest,
    GenerateTasksRequest,
    UpdateTaskRequest,
)
from worker.repository_worker import clone_and_index_repository, checkout_repository_ref
from worker.task_generation_worker import generate_tasks_with_gemini
from worker.validation_worker import (
    build_harbor_v25_package,
    generate_reference_patch,
    validate_with_docker_engine,
)

router = APIRouter()


@router.get("/health")
def health():
    return {"status": "ok"}


@router.get("/system/capabilities")
def capabilities():
    git_path = shutil.which("git")
    docker_path = shutil.which("docker")
    harbor_path = shutil.which(settings.harbor_bin)
    harbor_version = None
    if harbor_path:
        res = subprocess.run([harbor_path, "--version"], capture_output=True, text=True)
        harbor_version = (res.stdout or res.stderr).strip() or None
    return {
        "git": {"available": bool(git_path)},
        "docker": {"available": bool(docker_path)},
        "harbor": {"available": bool(harbor_path), "version": harbor_version},
        "gemini": {"available": bool(settings.gemini_api_key)},
    }


@router.get("/dashboard")
def dashboard():
    with get_db() as conn:
        repos = conn.execute("SELECT COUNT(*) FROM repositories").fetchone()[0]
        tasks = conn.execute("SELECT COUNT(*) FROM generated_tasks").fetchone()[0]
        passed = conn.execute(
            "SELECT COUNT(*) FROM docker_validation_results WHERE test_status = 'passed'"
        ).fetchone()[0]
        failed = conn.execute(
            "SELECT COUNT(*) FROM docker_validation_results WHERE test_status = 'failed' OR build_status = 'failed'"
        ).fetchone()[0]
        activity = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 20"
            ).fetchall()
        ]
    return {
        "totalRepositories": repos,
        "totalTasksGenerated": tasks,
        "successfulValidations": passed,
        "failedValidations": failed,
        "recentActivity": activity,
    }


@router.post("/repositories/connect")
def connect_repo(payload: ConnectRepoRequest):
    try:
        return clone_and_index_repository(str(payload.url))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/repositories/{repo_id}/checkout")
def checkout_repo(repo_id: str, payload: CheckoutRefRequest):
    try:
        return checkout_repository_ref(repo_id, payload.branch, payload.commit_sha)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/tasks/generate")
def generate_tasks(payload: GenerateTasksRequest):
    try:
        return generate_tasks_with_gemini(
            payload.repository_id, payload.count, payload.difficulty, payload.area
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.patch("/tasks/{task_id}")
def update_task(task_id: str, payload: UpdateTaskRequest):
    with get_db() as conn:
        row = conn.execute("SELECT * FROM generated_tasks WHERE id = ?", (task_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Task not found")
        updates = {}
        if payload.title is not None:
            updates["title"] = payload.title
        if payload.problem_statement is not None:
            updates["problem_statement"] = payload.problem_statement
        if payload.expected_behavior is not None:
            updates["expected_behavior"] = payload.expected_behavior
        if payload.difficulty is not None:
            updates["difficulty"] = payload.difficulty
        if updates:
            set_clause = ", ".join(f"{k} = ?" for k in updates)
            conn.execute(
                f"UPDATE generated_tasks SET {set_clause} WHERE id = ?",
                (*updates.values(), task_id),
            )
    return {"updated": True}


@router.post("/tasks/{task_id}/solution")
def create_solution(task_id: str):
    try:
        return generate_reference_patch(task_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/tasks/{task_id}/harbor")
def create_harbor_package(task_id: str):
    try:
        return build_harbor_v25_package(task_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/tasks/{task_id}/docker-validate")
def docker_validate(task_id: str):
    try:
        return validate_with_docker_engine(task_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
