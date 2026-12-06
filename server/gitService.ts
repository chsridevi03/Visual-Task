import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { REPOS_DIR, resolveInside } from './config.ts';
import { getDb, newId, nowIso } from './database.ts';
import { broadcastEvent } from './events.ts';

const execFileAsync = promisify(execFile);

const SAFE_SLUG_RE = /^[a-zA-Z0-9._-]+$/;
const SAFE_GIT_REF_RE = /^(?!-)[a-zA-Z0-9._/-]+$/;
const SAFE_SHA_RE = /^[a-fA-F0-9]{7,40}$/;

export interface ParsedGithubRepo {
  owner: string;
  name: string;
  canonicalUrl: string;
}

export function parseAndValidateGithubUrl(rawUrl: string): ParsedGithubRepo {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid repository URL. Please provide a full https://github.com/owner/repo URL.');
  }

  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'github.com') {
    throw new Error('Only public https://github.com/<owner>/<repo> URLs are supported.');
  }

  const parts = parsed.pathname
    .replace(/\.git$/i, '')
    .split('/')
    .filter(Boolean);

  if (parts.length !== 2) {
    throw new Error('GitHub URL must follow the format https://github.com/<owner>/<repo>.');
  }

  const [owner, name] = parts;
  if (!SAFE_SLUG_RE.test(owner) || !SAFE_SLUG_RE.test(name) || owner === '..' || name === '..') {
    throw new Error('Repository owner or name contains invalid characters.');
  }

  return {
    owner,
    name,
    canonicalUrl: `https://github.com/${owner}/${name}.git`,
  };
}

async function runGit(args: string[], cwd?: string): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    timeout: 60000,
    maxBuffer: 10 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  return stdout.trim();
}

function runGitCloneWithProgress(
  canonicalUrl: string,
  targetDir: string,
  repoId: string
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'git',
      ['clone', '--progress', '--depth', '40', '--no-single-branch', canonicalUrl, targetDir],
      {
        shell: false,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      }
    );

    let stderrBuf = '';
    let lastPct = 10;

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      stderrBuf += text;
      const pctMatch = text.match(/(\d{1,3})%/);
      if (pctMatch) {
        const parsed = Math.min(90, Math.max(lastPct, Number(pctMatch[1])));
        if (parsed > lastPct) {
          lastPct = parsed;
          broadcastEvent(
            {
              type: 'repo_clone',
              entityId: repoId,
              stage: 'cloning',
              progress: parsed,
              status: 'running',
              message: `Cloning repository (${parsed}%)`,
              detail: text.trim().split('\n').pop(),
            },
            false
          );
        }
      }
    });

    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(stderrBuf.trim() || `git clone failed with exit code ${code}`));
      }
    });
  });
}

async function fetchGithubApiInfo(owner: string, name: string): Promise<{
  description: string;
  stars: number;
  primaryLanguage: string;
  defaultBranch: string;
}> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Visual-Task-Factory',
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${name}`, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { description: '', stars: 0, primaryLanguage: '', defaultBranch: 'main' };
    }
    const data = (await res.json()) as {
      description?: string;
      stargazers_count?: number;
      language?: string;
      default_branch?: string;
    };
    return {
      description: data.description || '',
      stars: data.stargazers_count || 0,
      primaryLanguage: data.language || '',
      defaultBranch: data.default_branch || 'main',
    };
  } catch {
    return { description: '', stars: 0, primaryLanguage: '', defaultBranch: 'main' };
  }
}

export async function syncBranchesAndCommits(repoId: string, localPath: string, branch?: string) {
  const db = getDb();

  // Discover remote branches
  const rawBranches = await runGit(
    ['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin'],
    localPath
  );
  const branches = rawBranches
    .split('\n')
    .map((b) => b.replace(/^origin\//, '').trim())
    .filter((b) => b && b !== 'HEAD');

  const currentHeadSha = await runGit(['rev-parse', 'HEAD'], localPath);
  const currentBranchRaw = await runGit(['rev-parse', '--abbrev-ref', 'HEAD'], localPath);
  const activeBranch =
    branch || (currentBranchRaw !== 'HEAD' ? currentBranchRaw : branches[0] || 'main');

  const refToLog =
    branches.includes(activeBranch)
      ? `origin/${activeBranch}`
      : 'HEAD';

  const logOutput = await runGit(
    ['log', refToLog, '-n', '30', '--format=%H%x1f%h%x1f%an%x1f%ae%x1f%aI%x1f%s'],
    localPath
  );

  db.prepare(`DELETE FROM repository_commits WHERE repository_id = ?`).run(repoId);

  const insertCommit = db.prepare(
    `INSERT INTO repository_commits (id, repository_id, branch, commit_sha, short_sha, author_name, author_email, message, committed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const commits: Array<{
    id: string;
    branch: string;
    commit_sha: string;
    short_sha: string;
    author_name: string;
    author_email: string;
    message: string;
    committed_at: string;
  }> = [];

  for (const line of logOutput.split('\n').filter(Boolean)) {
    const [sha, shortSha, authorName, authorEmail, committedAt, message] = line.split('\x1f');
    if (!sha) continue;
    const item = {
      id: newId('cmt'),
      branch: activeBranch,
      commit_sha: sha,
      short_sha: shortSha || sha.slice(0, 7),
      author_name: authorName || 'Unknown',
      author_email: authorEmail || '',
      message: message || '',
      committed_at: committedAt || nowIso(),
    };
    insertCommit.run(
      item.id,
      repoId,
      item.branch,
      item.commit_sha,
      item.short_sha,
      item.author_name,
      item.author_email,
      item.message,
      item.committed_at
    );
    commits.push(item);
  }

  return { branches, commits, currentHeadSha, activeBranch };
}

export async function connectRepository(rawUrl: string) {
  const { owner, name, canonicalUrl } = parseAndValidateGithubUrl(rawUrl);
  const db = getDb();
  const displayUrl = `https://github.com/${owner}/${name}`;
  const targetDir = resolveInside(REPOS_DIR, `${owner}__${name}`);

  const existing = db.prepare(`SELECT * FROM repositories WHERE url = ?`).get(displayUrl) as
    | { id: string; local_path: string }
    | undefined;

  const repoId = existing?.id || newId('repo');
  const now = nowIso();

  const ghMeta = await fetchGithubApiInfo(owner, name);

  if (existing) {
    db.prepare(
      `UPDATE repositories SET status = 'cloning', error_message = NULL, description = ?, stars = ?, primary_language = ?, updated_at = ? WHERE id = ?`
    ).run(ghMeta.description, ghMeta.stars, ghMeta.primaryLanguage, now, repoId);
  } else {
    db.prepare(
      `INSERT INTO repositories (id, url, owner, name, default_branch, selected_branch, selected_commit_sha, local_path, status, description, stars, primary_language, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, '', ?, 'cloning', ?, ?, ?, ?, ?)`
    ).run(
      repoId,
      displayUrl,
      owner,
      name,
      ghMeta.defaultBranch,
      ghMeta.defaultBranch,
      targetDir,
      ghMeta.description,
      ghMeta.stars,
      ghMeta.primaryLanguage,
      now,
      now
    );
  }

  broadcastEvent({
    type: 'repo_clone',
    entityId: repoId,
    stage: 'starting',
    progress: 5,
    status: 'running',
    message: `Connecting to ${owner}/${name}...`,
  });

  try {
    if (fs.existsSync(path.join(targetDir, '.git'))) {
      broadcastEvent(
        {
          type: 'repo_clone',
          entityId: repoId,
          stage: 'fetching',
          progress: 50,
          status: 'running',
          message: `Updating local clone for ${owner}/${name}`,
        },
        false
      );
      await runGit(['fetch', '--all', '--prune'], targetDir);
    } else {
      if (fs.existsSync(targetDir)) {
        fs.rmSync(targetDir, { recursive: true, force: true });
      }
      await runGitCloneWithProgress(canonicalUrl, targetDir, repoId);
    }

    const { branches, commits, currentHeadSha, activeBranch } = await syncBranchesAndCommits(
      repoId,
      targetDir
    );

    db.prepare(
      `UPDATE repositories SET default_branch = ?, selected_branch = ?, selected_commit_sha = ?, status = 'ready', error_message = NULL, updated_at = ? WHERE id = ?`
    ).run(
      branches.includes(ghMeta.defaultBranch) ? ghMeta.defaultBranch : activeBranch,
      activeBranch,
      currentHeadSha,
      nowIso(),
      repoId
    );

    broadcastEvent({
      type: 'repo_clone',
      entityId: repoId,
      stage: 'completed',
      progress: 100,
      status: 'completed',
      message: `Cloned ${owner}/${name} at commit ${currentHeadSha.slice(0, 7)}`,
      detail: `Branch: ${activeBranch}, ${commits.length} recent commits indexed`,
    });

    return {
      repository: db.prepare(`SELECT * FROM repositories WHERE id = ?`).get(repoId),
      branches,
      commits,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    db.prepare(
      `UPDATE repositories SET status = 'error', error_message = ?, updated_at = ? WHERE id = ?`
    ).run(message, nowIso(), repoId);

    broadcastEvent({
      type: 'repo_clone',
      entityId: repoId,
      stage: 'error',
      progress: 0,
      status: 'error',
      message: `Failed to clone ${owner}/${name}`,
      detail: message,
    });
    throw new Error(message);
  }
}

export async function checkoutRepositoryRef(
  repoId: string,
  branch: string,
  commitSha?: string
) {
  const db = getDb();
  const repo = db.prepare(`SELECT * FROM repositories WHERE id = ?`).get(repoId) as
    | { id: string; owner: string; name: string; local_path: string; selected_branch: string }
    | undefined;
  if (!repo) {
    throw new Error('Repository not found.');
  }

  if (!SAFE_GIT_REF_RE.test(branch) || branch.includes('..')) {
    throw new Error('Invalid branch name.');
  }
  if (commitSha && !SAFE_SHA_RE.test(commitSha)) {
    throw new Error('Invalid commit SHA format.');
  }

  const targetRef = commitSha || `origin/${branch}`;
  await runGit(['checkout', '--detach', targetRef], repo.local_path);
  const exactSha = await runGit(['rev-parse', 'HEAD'], repo.local_path);

  const { branches, commits } = await syncBranchesAndCommits(repoId, repo.local_path, branch);

  db.prepare(
    `UPDATE repositories SET selected_branch = ?, selected_commit_sha = ?, updated_at = ? WHERE id = ?`
  ).run(branch, exactSha, nowIso(), repoId);

  broadcastEvent({
    type: 'repo_clone',
    entityId: repoId,
    stage: 'checkout',
    progress: 100,
    status: 'completed',
    message: `Checked out ${repo.owner}/${repo.name} (${branch} @ ${exactSha.slice(0, 7)})`,
  });

  return {
    repository: db.prepare(`SELECT * FROM repositories WHERE id = ?`).get(repoId),
    branches,
    commits,
  };
}
