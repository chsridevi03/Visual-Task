"""AI task generation worker using google-genai SDK and repository AST/file evidence."""

import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from google import genai
from google.genai import types
from backend.app.core.config import settings
from backend.app.database.db import get_db
from worker.analyze_ast import analyze_python_repo


def generate_tasks_with_gemini(
    repository_id: str, count: int, difficulty: str, area: str
) -> dict:
    if not settings.gemini_api_key:
        raise ValueError("GEMINI_API_KEY is not configured in environment.")

    with get_db() as conn:
        repo = conn.execute(
            "SELECT * FROM repositories WHERE id = ?", (repository_id,)
        ).fetchone()
        if not repo:
            raise ValueError("Repository not found.")

    repo_path = Path(repo["local_path"]).resolve()
    ast_summary = analyze_python_repo(str(repo_path))

    context_blocks = []
    for mod in ast_summary.get("modules", [])[:6]:
        if area != "all" and not mod["path"].startswith(area):
            continue
        file_path = (repo_path / mod["path"]).resolve()
        if str(file_path).startswith(str(repo_path)) and file_path.is_file():
            context_blocks.append(
                f"--- FILE: {mod['path']} ---\n{file_path.read_text(encoding='utf-8', errors='replace')[:3500]}"
            )

    client = genai.Client(api_key=settings.gemini_api_key)
    prompt = (
        f"Generate {count} {difficulty} software engineering tasks for {repo['owner']}/{repo['name']} "
        f"at commit {repo['selected_commit_sha']}.\n\nSource files:\n" + "\n".join(context_blocks)
    )
    response = client.models.generate_content(
        model="gemini-4-hydrogen",
        contents=prompt,
        config=types.GenerateContentConfig(response_mime_type="application/json"),
    )
    tasks = json.loads(response.text or "[]")
    now = datetime.now(timezone.utc).isoformat()
    created = []

    with get_db() as conn:
        for item in tasks:
            task_id = f"tsk_{uuid.uuid4().hex[:12]}"
            task_code = f"{repo['name'].lower()}-{task_id[-6:]}"
            conn.execute(
                """
                INSERT INTO generated_tasks (
                  id, repository_id, task_code, title, problem_statement, requirements_json,
                  relevant_files_json, expected_behavior, acceptance_criteria_json, test_cases_json,
                  difficulty, estimated_complexity, repo_url, branch_name, commit_sha, area,
                  status, evidence_verified, artifact_path, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 1, '', ?, ?)
                """,
                (
                    task_id,
                    repository_id,
                    task_code,
                    item.get("title", "Engineering Task"),
                    item.get("problem_statement", ""),
                    json.dumps(item.get("requirements", [])),
                    json.dumps(item.get("relevant_files", [])),
                    item.get("expected_behavior", ""),
                    json.dumps(item.get("acceptance_criteria", [])),
                    json.dumps(item.get("test_cases", [])),
                    difficulty,
                    item.get("estimated_complexity", "Medium"),
                    repo["url"],
                    repo["selected_branch"],
                    repo["selected_commit_sha"],
                    area,
                    now,
                    now,
                ),
            )
            created.append({"id": task_id, "task_code": task_code, "title": item.get("title")})

    return {"tasks": created}
