"""GitPython repository worker for cloning, branch/commit listing, and ref checkout."""

import re
import uuid
from datetime import datetime, timezone
from urllib.parse import urlparse
from git import Repo
from backend.app.core.config import settings
from backend.app.database.db import get_db

SAFE_SEGMENT = re.compile(r"^[A-Za-z0-9._-]+$")


def validate_github_url(url: str) -> tuple[str, str, str]:
    parsed = urlparse(url.strip())
    if parsed.scheme != "https" or parsed.netloc.lower() != "github.com":
        raise ValueError("Only public https://github.com/<owner>/<repo> URLs are allowed.")
    parts = [p for p in parsed.path.removesuffix(".git").split("/") if p]
    if len(parts) != 2 or not all(SAFE_SEGMENT.match(p) for p in parts):
        raise ValueError("Invalid GitHub repository URL format.")
    owner, name = parts
    return owner, name, f"https://github.com/{owner}/{name}.git"


def clone_and_index_repository(url: str) -> dict:
    owner, name, canonical = validate_github_url(url)
    target_dir = (settings.repositories_dir / f"{owner}__{name}").resolve()
    if not str(target_dir).startswith(str(settings.repositories_dir.resolve())):
        raise ValueError("Invalid target directory.")

    if (target_dir / ".git").exists():
        repo = Repo(target_dir)
        repo.remotes.origin.fetch(prune=True)
    else:
        repo = Repo.clone_from(canonical, target_dir, depth=40)

    head_sha = repo.head.commit.hexsha
    branch = repo.active_branch.name if not repo.head.is_detached else "main"
    repo_id = f"repo_{uuid.uuid4().hex[:12]}"
    now = datetime.now(timezone.utc).isoformat()

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO repositories (id, url, owner, name, default_branch, selected_branch, selected_commit_sha, local_path, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, ?)
            ON CONFLICT(url) DO UPDATE SET selected_commit_sha=excluded.selected_commit_sha, status='ready', updated_at=excluded.updated_at
            """,
            (repo_id, f"https://github.com/{owner}/{name}", owner, name, branch, branch, head_sha, str(target_dir), now, now),
        )

    return {"owner": owner, "name": name, "branch": branch, "commit_sha": head_sha}


def checkout_repository_ref(repo_id: str, branch: str, commit_sha: str | None = None) -> dict:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM repositories WHERE id = ?", (repo_id,)).fetchone()
        if not row:
            raise ValueError("Repository not found")
        repo = Repo(row["local_path"])
        target = commit_sha or f"origin/{branch}"
        repo.git.checkout(target, detach=True)
        exact_sha = repo.head.commit.hexsha
        conn.execute(
            "UPDATE repositories SET selected_branch = ?, selected_commit_sha = ?, updated_at = ? WHERE id = ?",
            (branch, exact_sha, datetime.now(timezone.utc).isoformat(), repo_id),
        )
    return {"branch": branch, "commit_sha": exact_sha}
