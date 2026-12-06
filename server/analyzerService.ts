import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ROOT_DIR, resolveInside } from './config.ts';
import { getDb, newId, nowIso } from './database.ts';
import { broadcastEvent } from './events.ts';

const execFileAsync = promisify(execFile);

const IGNORE_DIRS = new Set([
  '.git',
  'node_modules',
  '__pycache__',
  '.venv',
  'venv',
  'dist',
  'build',
  '.mypy_cache',
  '.pytest_cache',
  '.tox',
  'coverage',
]);

const EXT_LANG_MAP: Record<string, string> = {
  '.py': 'Python',
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.js': 'JavaScript',
  '.jsx': 'JavaScript',
  '.cpp': 'C++',
  '.cc': 'C++',
  '.cxx': 'C++',
  '.hpp': 'C++',
  '.h': 'C/C++',
  '.c': 'C',
  '.rs': 'Rust',
  '.go': 'Go',
  '.java': 'Java',
  '.md': 'Markdown',
  '.yml': 'YAML',
  '.yaml': 'YAML',
  '.toml': 'TOML',
  '.json': 'JSON',
  '.sh': 'Shell',
  '.cmake': 'CMake',
};

interface WalkStats {
  allFiles: string[];
  languageCounts: Record<string, { files: number; lines: number }>;
  areaFiles: Record<string, number>;
  testFiles: string[];
  importantFiles: string[];
}

function walkRepo(rootDir: string): WalkStats {
  const allFiles: string[] = [];
  const languageCounts: Record<string, { files: number; lines: number }> = {};
  const areaFiles: Record<string, number> = {};
  const testFiles: string[] = [];
  const importantFiles: string[] = [];

  function recurse(dir: string) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        recurse(full);
      } else if (entry.isFile()) {
        const rel = path.relative(rootDir, full).replace(/\\/g, '/');
        allFiles.push(rel);

        const topDir = rel.includes('/') ? rel.split('/')[0] : '(root)';
        areaFiles[topDir] = (areaFiles[topDir] || 0) + 1;

        const ext = path.extname(entry.name).toLowerCase();
        const lang = EXT_LANG_MAP[ext];
        if (lang) {
          let lineCount = 0;
          try {
            const stat = fs.statSync(full);
            if (stat.size < 512 * 1024) {
              lineCount = fs.readFileSync(full, 'utf-8').split('\n').length;
            }
          } catch {
            lineCount = 0;
          }
          if (!languageCounts[lang]) {
            languageCounts[lang] = { files: 0, lines: 0 };
          }
          languageCounts[lang].files += 1;
          languageCounts[lang].lines += lineCount;
        }

        const lower = rel.toLowerCase();
        if (
          lower.includes('test') ||
          lower.endsWith('.spec.ts') ||
          lower.endsWith('.test.ts') ||
          lower.endsWith('.spec.js') ||
          lower.endsWith('.test.js')
        ) {
          testFiles.push(rel);
        }

        if (
          /^(readme|pyproject\.toml|setup\.py|setup\.cfg|requirements.*\.txt|package\.json|cmakelists\.txt|meson\.build|makefile|cargo\.toml)$/i.test(
            entry.name
          ) ||
          ((ext === '.py' || ext === '.ts' || ext === '.cpp' || ext === '.h') &&
            !lower.includes('test') &&
            !lower.startsWith('docs/'))
        ) {
          if (importantFiles.length < 60) {
            importantFiles.push(rel);
          }
        }
      }
    }
  }

  recurse(rootDir);
  return { allFiles, languageCounts, areaFiles, testFiles, importantFiles };
}

function extractRegexSymbols(repoDir: string, files: string[]) {
  const symbols: Array<{ path: string; classes: Array<{ name: string; line: number; methods: string[] }>; functions: Array<{ name: string; line: number; args: string[] }> }> = [];

  for (const rel of files.slice(0, 80)) {
    const ext = path.extname(rel).toLowerCase();
    if (!['.ts', '.tsx', '.js', '.jsx', '.cpp', '.cc', '.h', '.hpp', '.c'].includes(ext)) continue;
    try {
      const full = resolveInside(repoDir, rel);
      const content = fs.readFileSync(full, 'utf-8');
      const lines = content.split('\n');
      const classes: Array<{ name: string; line: number; methods: string[] }> = [];
      const functions: Array<{ name: string; line: number; args: string[] }> = [];

      lines.forEach((line, idx) => {
        const classMatch = line.match(/^\s*(?:export\s+)?(?:abstract\s+)?class\s+([A-Za-z_][A-Za-z0-9_]*)/);
        if (classMatch) {
          classes.push({ name: classMatch[1], line: idx + 1, methods: [] });
        }
        const fnMatch = line.match(
          /^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/
        );
        if (fnMatch) {
          functions.push({
            name: fnMatch[1],
            line: idx + 1,
            args: fnMatch[2]
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
              .slice(0, 6),
          });
        }
        const cppFnMatch =
          ext === '.cpp' || ext === '.cc' || ext === '.h' || ext === '.hpp'
            ? line.match(/^\s*(?:virtual\s+|inline\s+|static\s+)?[A-Za-z0-9_:<>]+\s+([A-Za-z_][A-Za-z0-9_:~]*)\s*\(([^;)]*)\)\s*(?:const)?\s*\{?/)
            : null;
        if (cppFnMatch && !['if', 'for', 'while', 'switch', 'return'].includes(cppFnMatch[1])) {
          functions.push({
            name: cppFnMatch[1],
            line: idx + 1,
            args: cppFnMatch[2]
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
              .slice(0, 6),
          });
        }
      });

      if (classes.length > 0 || functions.length > 0) {
        symbols.push({ path: rel, classes: classes.slice(0, 15), functions: functions.slice(0, 25) });
      }
    } catch {
      // skip unreadable
    }
  }
  return symbols;
}

function detectBuildAndTest(repoDir: string) {
  const dependencies: Array<{ name: string; source: string; version?: string }> = [];
  const buildCommands: string[] = [];
  const testCommands: string[] = [];

  const pkgJsonPath = path.join(repoDir, 'package.json');
  if (fs.existsSync(pkgJsonPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        scripts?: Record<string, string>;
      };
      for (const [dep, ver] of Object.entries(pkg.dependencies || {})) {
        dependencies.push({ name: dep, version: ver, source: 'package.json' });
      }
      for (const [dep, ver] of Object.entries(pkg.devDependencies || {})) {
        dependencies.push({ name: dep, version: ver, source: 'package.json (dev)' });
      }
      if (pkg.scripts?.build) buildCommands.push(`npm run build (${pkg.scripts.build})`);
      if (pkg.scripts?.test) testCommands.push(`npm test (${pkg.scripts.test})`);
      else testCommands.push('npx vitest run');
    } catch {
      // ignore invalid package.json
    }
  }

  const pyprojectPath = path.join(repoDir, 'pyproject.toml');
  if (fs.existsSync(pyprojectPath)) {
    const content = fs.readFileSync(pyprojectPath, 'utf-8');
    const depsMatches = content.match(/"([a-zA-Z0-9._-]+)(?:[><=!~][^"]*)?"/g) || [];
    for (const m of depsMatches.slice(0, 30)) {
      const clean = m.replace(/"/g, '').split(/[><=!~\s[]/)[0];
      if (clean && !dependencies.some((d) => d.name === clean)) {
        dependencies.push({ name: clean, source: 'pyproject.toml' });
      }
    }
    buildCommands.push('pip install -e .');
    testCommands.push('pytest');
  }

  const reqPath = path.join(repoDir, 'requirements.txt');
  if (fs.existsSync(reqPath)) {
    const lines = fs.readFileSync(reqPath, 'utf-8').split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const pkgName = trimmed.split(/[><=!~\s[]/)[0];
      if (pkgName) dependencies.push({ name: pkgName, version: trimmed, source: 'requirements.txt' });
    }
    if (!testCommands.includes('pytest')) testCommands.push('pytest');
  }

  const cmakePath = path.join(repoDir, 'CMakeLists.txt');
  if (fs.existsSync(cmakePath)) {
    buildCommands.push('cmake -B build && cmake --build build');
    testCommands.push('ctest --test-dir build --output-on-failure');
  }

  const makefilePath = path.join(repoDir, 'Makefile');
  if (fs.existsSync(makefilePath)) {
    buildCommands.push('make');
    testCommands.push('make test');
  }

  return {
    dependencies: dependencies.slice(0, 50),
    buildCommands: Array.from(new Set(buildCommands)),
    testCommands: Array.from(new Set(testCommands)),
  };
}

export async function analyzeRepository(repoId: string) {
  const db = getDb();
  const repo = db.prepare(`SELECT * FROM repositories WHERE id = ?`).get(repoId) as
    | {
        id: string;
        owner: string;
        name: string;
        local_path: string;
        selected_commit_sha: string;
        primary_language: string;
      }
    | undefined;

  if (!repo) {
    throw new Error('Repository not found.');
  }
  if (!fs.existsSync(repo.local_path)) {
    throw new Error('Repository is not cloned locally yet. Please clone it first.');
  }

  broadcastEvent({
    type: 'repo_analyze',
    entityId: repoId,
    stage: 'walking',
    progress: 15,
    status: 'running',
    message: `Scanning files and structure for ${repo.owner}/${repo.name}`,
  });

  const walk = walkRepo(repo.local_path);

  broadcastEvent(
    {
      type: 'repo_analyze',
      entityId: repoId,
      stage: 'symbols',
      progress: 45,
      status: 'running',
      message: `Extracting classes, functions, and dependencies (${walk.allFiles.length} files)`,
    },
    false
  );

  // Run Python AST extractor if Python files exist
  let pythonAst: {
    python_files: number;
    total_classes: number;
    total_functions: number;
    test_files: string[];
    modules: Array<{
      path: string;
      is_test: boolean;
      line_count: number;
      classes: Array<{ name: string; line: number; methods: string[]; doc?: string }>;
      functions: Array<{ name: string; line: number; args: string[]; doc?: string }>;
      imports: string[];
    }>;
  } | null = null;

  if ((walk.languageCounts['Python']?.files || 0) > 0) {
    try {
      const scriptPath = path.join(ROOT_DIR, 'worker', 'analyze_ast.py');
      const { stdout } = await execFileAsync('python3', [scriptPath, repo.local_path], {
        timeout: 20000,
        maxBuffer: 10 * 1024 * 1024,
      });
      pythonAst = JSON.parse(stdout);
    } catch {
      pythonAst = null;
    }
  }

  const nonPySymbols = extractRegexSymbols(repo.local_path, walk.allFiles);
  const combinedSymbols = [
    ...(pythonAst?.modules
      .filter((m) => !m.is_test && (m.classes.length > 0 || m.functions.length > 0))
      .slice(0, 40)
      .map((m) => ({ path: m.path, classes: m.classes, functions: m.functions })) || []),
    ...nonPySymbols,
  ].slice(0, 60);

  const { dependencies, buildCommands, testCommands } = detectBuildAndTest(repo.local_path);

  let readmeExcerpt = '';
  for (const candidate of ['README.md', 'README.rst', 'README.txt', 'readme.md']) {
    const p = path.join(repo.local_path, candidate);
    if (fs.existsSync(p)) {
      readmeExcerpt = fs.readFileSync(p, 'utf-8').slice(0, 3000);
      break;
    }
  }

  // Build sorted language breakdown
  const totalLines = Object.values(walk.languageCounts).reduce((acc, v) => acc + v.lines, 0) || 1;
  const languages = Object.entries(walk.languageCounts)
    .map(([name, stats]) => ({
      name,
      files: stats.files,
      lines: stats.lines,
      percentage: Math.round((stats.lines / totalLines) * 1000) / 10,
    }))
    .sort((a, b) => b.lines - a.lines);

  const primaryLang =
    languages.find((l) => !['Markdown', 'JSON', 'YAML', 'TOML'].includes(l.name))?.name ||
    repo.primary_language ||
    languages[0]?.name ||
    'Unknown';

  if (primaryLang && primaryLang !== 'Unknown') {
    db.prepare(`UPDATE repositories SET primary_language = ?, updated_at = ? WHERE id = ?`).run(
      primaryLang,
      nowIso(),
      repoId
    );
  }

  const areas = Object.entries(walk.areaFiles)
    .map(([name, fileCount]) => ({ name, fileCount }))
    .sort((a, b) => b.fileCount - a.fileCount);

  // Build grounded task opportunities from real symbol & file observations
  const opportunities: Array<{
    title: string;
    area: string;
    rationale: string;
    targetFiles: string[];
  }> = [];

  for (const mod of combinedSymbols.slice(0, 8)) {
    const area = mod.path.includes('/') ? mod.path.split('/')[0] : '(root)';
    const symbolNames = [
      ...mod.classes.map((c) => c.name),
      ...mod.functions.map((f) => f.name),
    ].slice(0, 4);
    if (symbolNames.length > 0) {
      opportunities.push({
        title: `Extend & edge-case harden ${path.basename(mod.path)}`,
        area,
        rationale: `Contains ${mod.classes.length} classes and ${mod.functions.length} functions (${symbolNames.join(', ')}) suitable for feature extension or validation hardening.`,
        targetFiles: [mod.path],
      });
    }
  }

  const analysisId = newId('anl');
  const createdAt = nowIso();

  db.prepare(`DELETE FROM analysis_results WHERE repository_id = ?`).run(repoId);
  db.prepare(
    `INSERT INTO analysis_results (
      id, repository_id, commit_sha, languages_json, structure_json, important_files_json,
      symbols_json, tests_json, dependencies_json, build_commands_json, test_commands_json,
      areas_json, opportunities_json, readme_excerpt, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    analysisId,
    repoId,
    repo.selected_commit_sha,
    JSON.stringify(languages),
    JSON.stringify({ totalFiles: walk.allFiles.length, sampleTree: walk.allFiles.slice(0, 200) }),
    JSON.stringify(walk.importantFiles),
    JSON.stringify(combinedSymbols),
    JSON.stringify(walk.testFiles.slice(0, 100)),
    JSON.stringify(dependencies),
    JSON.stringify(buildCommands),
    JSON.stringify(testCommands),
    JSON.stringify(areas),
    JSON.stringify(opportunities),
    readmeExcerpt,
    createdAt
  );

  broadcastEvent({
    type: 'repo_analyze',
    entityId: repoId,
    stage: 'completed',
    progress: 100,
    status: 'completed',
    message: `Analyzed ${repo.owner}/${repo.name}: ${walk.allFiles.length} files, ${walk.testFiles.length} tests`,
    detail: `Primary language: ${primaryLang}`,
  });

  return getLatestAnalysis(repoId);
}

export function getLatestAnalysis(repoId: string) {
  const db = getDb();
  const row = db
    .prepare(`SELECT * FROM analysis_results WHERE repository_id = ? ORDER BY created_at DESC LIMIT 1`)
    .get(repoId) as Record<string, string> | undefined;
  if (!row) return null;

  return {
    id: row.id,
    repository_id: row.repository_id,
    commit_sha: row.commit_sha,
    languages: JSON.parse(row.languages_json),
    structure: JSON.parse(row.structure_json),
    important_files: JSON.parse(row.important_files_json),
    symbols: JSON.parse(row.symbols_json),
    tests: JSON.parse(row.tests_json),
    dependencies: JSON.parse(row.dependencies_json),
    build_commands: JSON.parse(row.build_commands_json),
    test_commands: JSON.parse(row.test_commands_json),
    areas: JSON.parse(row.areas_json),
    opportunities: JSON.parse(row.opportunities_json),
    readme_excerpt: row.readme_excerpt,
    created_at: row.created_at,
  };
}
