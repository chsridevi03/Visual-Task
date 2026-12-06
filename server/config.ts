import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const ROOT_DIR = process.cwd();
export const ARTIFACTS_DIR = path.resolve(ROOT_DIR, process.env.ARTIFACTS_DIR || 'artifacts');
export const REPOS_DIR = path.join(ARTIFACTS_DIR, 'repositories');
export const TASKS_DIR = path.join(ARTIFACTS_DIR, 'generated_tasks');
export const HARBOR_DIR = path.join(ARTIFACTS_DIR, 'harbor_packages');
export const LOGS_DIR = path.join(ARTIFACTS_DIR, 'validation_logs');
export const WORKTREES_DIR = path.join(ARTIFACTS_DIR, 'worktrees');
export const DB_PATH = path.resolve(ROOT_DIR, process.env.DATABASE_PATH || path.join(ARTIFACTS_DIR, 'visual_task_factory.db'));

export function ensureArtifactDirs(): void {
  for (const dir of [ARTIFACTS_DIR, REPOS_DIR, TASKS_DIR, HARBOR_DIR, LOGS_DIR, WORKTREES_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function resolveInside(baseDir: string, relativeOrUnsafePath: string): string {
  const normalizedBase = path.resolve(baseDir);
  const cleaned = relativeOrUnsafePath.replace(/^[/\\]+/, '');
  const resolved = path.resolve(normalizedBase, cleaned);
  if (resolved !== normalizedBase && !resolved.startsWith(normalizedBase + path.sep)) {
    throw new Error(`Path escapes allowed directory: ${relativeOrUnsafePath}`);
  }
  return resolved;
}

export interface ToolCapability {
  available: boolean;
  version: string | null;
  detail: string;
}

export interface SystemCapabilities {
  gemini: ToolCapability;
  git: ToolCapability;
  python: ToolCapability;
  docker: ToolCapability;
  harbor: ToolCapability;
  githubTokenConfigured: boolean;
  artifactsDir: string;
  databasePath: string;
}

async function checkCommand(cmd: string, args: string[]): Promise<ToolCapability> {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, { timeout: 4000 });
    const text = (stdout || stderr || '').trim().split('\n')[0] || 'Available';
    return { available: true, version: text, detail: text };
  } catch (err: unknown) {
    const error = err as { code?: string; message?: string; stderr?: string };
    if (error.code === 'ENOENT') {
      return {
        available: false,
        version: null,
        detail: `Command "${cmd}" is not installed in the current runtime PATH.`,
      };
    }
    return {
      available: false,
      version: null,
      detail: (error.stderr || error.message || `${cmd} check failed`).trim(),
    };
  }
}

export async function getSystemCapabilities(): Promise<SystemCapabilities> {
  const harborBin = process.env.HARBOR_BIN || 'harbor';
  const [git, python, dockerVersion, dockerDaemon, harbor] = await Promise.all([
    checkCommand('git', ['--version']),
    checkCommand('python3', ['--version']),
    checkCommand('docker', ['--version']),
    checkCommand('docker', ['info', '--format', '{{.ServerVersion}}']),
    checkCommand(harborBin, ['--version']),
  ]);

  const docker: ToolCapability = dockerDaemon.available
    ? {
        available: true,
        version: dockerVersion.version || `Docker ${dockerDaemon.version}`,
        detail: `Docker Engine ${dockerDaemon.version} running`,
      }
    : {
        available: false,
        version: dockerVersion.version,
        detail: dockerVersion.available
          ? `Docker CLI installed (${dockerVersion.version}) but daemon is unreachable: ${dockerDaemon.detail}`
          : 'Docker Engine is not installed or socket is unavailable in this environment.',
      };

  const geminiConfigured = Boolean(
    process.env.GEMINI_API_KEY &&
      process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY' &&
      process.env.GEMINI_API_KEY.trim().length > 10
  );

  return {
    gemini: {
      available: geminiConfigured,
      version: geminiConfigured ? 'gemini-4-hydrogen' : null,
      detail: geminiConfigured
        ? 'Gemini API key configured on server (model: gemini-4-hydrogen).'
        : 'GEMINI_API_KEY is not configured in the server environment.',
    },
    git,
    python,
    docker,
    harbor: harbor.available
      ? harbor
      : {
          available: false,
          version: null,
          detail:
            'Harbor CLI (v0.25.x) is not installed in this container. Packages are still generated and structurally validated against the Harbor v0.25.x specification.',
        },
    githubTokenConfigured: Boolean(process.env.GITHUB_TOKEN && process.env.GITHUB_TOKEN.trim().length > 0),
    artifactsDir: ARTIFACTS_DIR,
    databasePath: DB_PATH,
  };
}
