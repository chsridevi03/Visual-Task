import { useEffect, useState } from 'react';
import { Code2, Cpu, FileCode, FolderTree, Loader2, SearchCode, Terminal } from 'lucide-react';
import { api } from '../services/api';
import type { AnalysisResult, NavSection, Repository } from '../types/factory';

interface RepositoryAnalyzerPageProps {
  repositories: Repository[];
  selectedRepoId: string;
  onSelectRepo: (repoId: string) => void;
  selectedArea: string;
  onSelectArea: (area: string) => void;
  onNavigate: (section: NavSection) => void;
  notify: (type: 'success' | 'error' | 'info' | 'warning', title: string, detail?: string) => void;
}

export function RepositoryAnalyzerPage({
  repositories,
  selectedRepoId,
  onSelectRepo,
  selectedArea,
  onSelectArea,
  onNavigate,
  notify,
}: RepositoryAnalyzerPageProps) {
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [loading, setLoading] = useState(false);

  const activeRepo = repositories.find((r) => r.id === selectedRepoId) || repositories[0] || null;

  useEffect(() => {
    if (!activeRepo) {
      setAnalysis(null);
      return;
    }
    setLoading(true);
    api
      .getAnalysis(activeRepo.id)
      .then((res) => setAnalysis(res.analysis))
      .catch(() => setAnalysis(null))
      .finally(() => setLoading(false));
  }, [activeRepo?.id, activeRepo?.selected_commit_sha]);

  async function handleAnalyze() {
    if (!activeRepo) return;
    setAnalyzing(true);
    try {
      const res = await api.analyzeRepository(activeRepo.id);
      setAnalysis(res.analysis);
      notify(
        'success',
        `Analyzed ${activeRepo.owner}/${activeRepo.name}`,
        `${res.analysis.structure.totalFiles} files and ${res.analysis.tests.length} test files indexed`
      );
    } catch (err: unknown) {
      notify('error', 'Analysis failed', err instanceof Error ? err.message : String(err));
    } finally {
      setAnalyzing(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Controls */}
      <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-xs font-medium text-slate-400" htmlFor="analyzer-repo-select">
            Repository:
          </label>
          <select
            id="analyzer-repo-select"
            value={activeRepo?.id || ''}
            onChange={(e) => onSelectRepo(e.target.value)}
            className="rounded-lg bg-[#0B1020] border border-slate-700/80 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
          >
            {repositories.length === 0 && <option value="">No repositories connected</option>}
            {repositories.map((r) => (
              <option key={r.id} value={r.id}>
                {r.owner}/{r.name} ({r.selected_branch} @ {r.selected_commit_sha.slice(0, 7)})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={!activeRepo || analyzing}
            onClick={handleAnalyze}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-medium text-white inline-flex items-center gap-2 whitespace-nowrap"
          >
            {analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <SearchCode className="h-4 w-4" />}
            <span>{analyzing ? 'Analyzing Codebase...' : analysis ? 'Re-Analyze Repository' : 'Analyze Repository'}</span>
          </button>
          {analysis && (
            <button
              type="button"
              onClick={() => onNavigate('generator')}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Cpu className="h-4 w-4" />
              <span>Generate Tasks</span>
            </button>
          )}
        </div>
      </div>

      {!activeRepo ? (
        <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-10 text-center">
          <p className="text-sm text-slate-400">Connect and clone a GitHub repository first.</p>
          <button
            type="button"
            onClick={() => onNavigate('connect')}
            className="mt-4 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white"
          >
            Go to Connect Repository
          </button>
        </div>
      ) : loading ? (
        <div className="h-64 rounded-xl bg-[#11182B] border border-slate-800/90 animate-pulse" />
      ) : !analysis ? (
        <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-10 text-center">
          <p className="text-sm text-slate-300">
            Repository <span className="font-mono text-indigo-300">{activeRepo.owner}/{activeRepo.name}</span> is ready for structural and AST analysis.
          </p>
          <button
            type="button"
            onClick={handleAnalyze}
            className="mt-4 px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white"
          >
            Run Repository Analyzer
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Areas Selector */}
          <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800/80 pb-3.5">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">Select Target Repository Area</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Scope AI task generation to a specific module or directory ({analysis.structure.totalFiles} total files)
                </p>
              </div>
              <span className="font-mono text-xs text-slate-400">
                Commit {analysis.commit_sha.slice(0, 7)}
              </span>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onSelectArea('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  selectedArea === 'all'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                }`}
              >
                All Areas ({analysis.structure.totalFiles})
              </button>
              {analysis.areas.slice(0, 12).map((area) => (
                <button
                  key={area.name}
                  type="button"
                  onClick={() => onSelectArea(area.name)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-colors ${
                    selectedArea === area.name
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {area.name} ({area.fileCount})
                </button>
              ))}
            </div>
          </div>

          {/* Languages + Build & Test Commands */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
              <h3 className="text-sm font-semibold text-slate-100 border-b border-slate-800/80 pb-3">
                Programming Languages
              </h3>
              <div className="mt-4 space-y-3">
                {analysis.languages.slice(0, 8).map((lang) => (
                  <div key={lang.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-200 font-medium">{lang.name}</span>
                      <span className="font-mono tabular-nums text-slate-400">
                        {lang.files} files · {lang.lines.toLocaleString()} lines ({lang.percentage}%)
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-blue-500"
                        style={{ width: `${Math.max(2, lang.percentage)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5 space-y-4">
              <h3 className="text-sm font-semibold text-slate-100 border-b border-slate-800/80 pb-3 flex items-center gap-2">
                <Terminal className="h-4 w-4 text-indigo-400" />
                <span>Build & Test Commands</span>
              </h3>
              <div>
                <p className="text-xs font-medium text-slate-400 mb-2">Build Commands</p>
                {analysis.build_commands.length === 0 ? (
                  <p className="text-xs text-slate-500">No build script detected.</p>
                ) : (
                  <div className="space-y-1.5">
                    {analysis.build_commands.map((cmd) => (
                      <div key={cmd} className="rounded-md bg-[#0B1020] border border-slate-800 px-3 py-1.5 font-mono text-xs text-slate-200">
                        {cmd}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <p className="text-xs font-medium text-slate-400 mb-2">Test Commands</p>
                {analysis.test_commands.length === 0 ? (
                  <p className="text-xs text-slate-500">No test runner detected.</p>
                ) : (
                  <div className="space-y-1.5">
                    {analysis.test_commands.map((cmd) => (
                      <div key={cmd} className="rounded-md bg-[#0B1020] border border-slate-800 px-3 py-1.5 font-mono text-xs text-emerald-300">
                        {cmd}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Symbols & Task Opportunities */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
              <h3 className="text-sm font-semibold text-slate-100 border-b border-slate-800/80 pb-3 flex items-center gap-2">
                <Code2 className="h-4 w-4 text-indigo-400" />
                <span>Extracted Classes & Functions ({analysis.symbols.length} modules)</span>
              </h3>
              <div className="mt-3 max-h-96 overflow-y-auto divide-y divide-slate-800/60">
                {analysis.symbols.map((sym) => (
                  <div key={sym.path} className="py-3 space-y-1.5">
                    <div className="font-mono text-xs text-indigo-300">{sym.path}</div>
                    {sym.classes.length > 0 && (
                      <div className="text-xs text-slate-300">
                        Classes: <span className="font-mono text-slate-400">{sym.classes.map((c) => c.name).join(', ')}</span>
                      </div>
                    )}
                    {sym.functions.length > 0 && (
                      <div className="text-xs text-slate-300">
                        Functions:{' '}
                        <span className="font-mono text-slate-400">
                          {sym.functions.slice(0, 8).map((f) => f.name).join(', ')}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
              <h3 className="text-sm font-semibold text-slate-100 border-b border-slate-800/80 pb-3 flex items-center gap-2">
                <FileCode className="h-4 w-4 text-blue-400" />
                <span>Identified Task Opportunities & Tests</span>
              </h3>
              <div className="mt-3 max-h-96 overflow-y-auto divide-y divide-slate-800/60">
                {analysis.opportunities.map((opp, idx) => (
                  <div key={idx} className="py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-200">{opp.title}</span>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectArea(opp.area);
                          onNavigate('generator');
                        }}
                        className="text-xs font-medium text-indigo-400 hover:text-indigo-300 whitespace-nowrap shrink-0"
                      >
                        Target Area
                      </button>
                    </div>
                    <p className="text-xs text-slate-400">{opp.rationale}</p>
                    <p className="font-mono text-xs text-slate-500">{opp.targetFiles.join(', ')}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Dependencies, Tests & Structure */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
              <h3 className="text-sm font-semibold text-slate-100 border-b border-slate-800/80 pb-3">
                Dependencies ({analysis.dependencies.length})
              </h3>
              <div className="mt-3 max-h-64 overflow-y-auto divide-y divide-slate-800/50 text-xs">
                {analysis.dependencies.map((d, idx) => (
                  <div key={`${d.name}-${idx}`} className="py-2 flex items-center justify-between gap-2">
                    <span className="font-mono text-slate-200">{d.name}</span>
                    <span className="text-slate-500">{d.source}</span>
                  </div>
                ))}
                {analysis.dependencies.length === 0 && (
                  <p className="text-slate-500 py-4">No manifest dependencies parsed.</p>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
              <h3 className="text-sm font-semibold text-slate-100 border-b border-slate-800/80 pb-3">
                Existing Tests ({analysis.tests.length})
              </h3>
              <div className="mt-3 max-h-64 overflow-y-auto space-y-1.5 font-mono text-xs text-slate-300">
                {analysis.tests.map((t) => (
                  <div key={t} className="truncate">
                    {t}
                  </div>
                ))}
                {analysis.tests.length === 0 && (
                  <p className="text-slate-500 font-sans">No test files detected.</p>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
              <h3 className="text-sm font-semibold text-slate-100 border-b border-slate-800/80 pb-3 flex items-center gap-2">
                <FolderTree className="h-4 w-4 text-slate-400" />
                <span>Repository File Sample</span>
              </h3>
              <div className="mt-3 max-h-64 overflow-y-auto space-y-1 font-mono text-xs text-slate-400">
                {analysis.structure.sampleTree.slice(0, 60).map((f) => (
                  <div key={f} className="truncate">
                    {f}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
