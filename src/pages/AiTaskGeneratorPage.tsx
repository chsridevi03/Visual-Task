import { useEffect, useState } from 'react';
import { Check, Cpu, Eye, Loader2, RefreshCw, X } from 'lucide-react';
import { api } from '../services/api';
import type { AnalysisResult, GeneratedTask, NavSection, Repository } from '../types/factory';
import { StatusText } from '../components/StatusText';

interface AiTaskGeneratorPageProps {
  repositories: Repository[];
  selectedRepoId: string;
  onSelectRepo: (repoId: string) => void;
  selectedArea: string;
  onSelectArea: (area: string) => void;
  tasks: GeneratedTask[];
  onSelectTask: (taskId: string) => void;
  onRefresh: () => Promise<void>;
  onNavigate: (section: NavSection) => void;
  notify: (type: 'success' | 'error' | 'info' | 'warning', title: string, detail?: string) => void;
}

export function AiTaskGeneratorPage({
  repositories,
  selectedRepoId,
  onSelectRepo,
  selectedArea,
  onSelectArea,
  tasks,
  onSelectTask,
  onRefresh,
  onNavigate,
  notify,
}: AiTaskGeneratorPageProps) {
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [count, setCount] = useState(2);
  const [generating, setGenerating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);

  const activeRepo = repositories.find((r) => r.id === selectedRepoId) || repositories[0] || null;
  const repoTasks = activeRepo ? tasks.filter((t) => t.repository_id === activeRepo.id) : tasks;

  useEffect(() => {
    if (!activeRepo) {
      setAnalysis(null);
      return;
    }
    api
      .getAnalysis(activeRepo.id)
      .then((res) => setAnalysis(res.analysis))
      .catch(() => setAnalysis(null));
  }, [activeRepo?.id]);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeRepo) {
      notify('error', 'No repository selected', 'Connect and clone a repository first.');
      return;
    }
    setGenerating(true);
    try {
      const res = await api.generateTasks({
        repository_id: activeRepo.id,
        count,
        difficulty,
        area: selectedArea,
      });
      await onRefresh();
      if (res.tasks[0]) {
        onSelectTask(res.tasks[0].id);
      }
      notify(
        'success',
        `Generated ${res.tasks.length} verified task(s)`,
        `Grounded in ${activeRepo.owner}/${activeRepo.name} @ ${activeRepo.selected_commit_sha.slice(0, 7)}`
      );
    } catch (err: unknown) {
      notify('error', 'AI task generation failed', err instanceof Error ? err.message : String(err));
    } finally {
      setGenerating(false);
    }
  }

  async function handleAction(taskId: string, action: 'approve' | 'reject' | 'regenerate') {
    setBusyId(taskId);
    try {
      if (action === 'approve') {
        await api.approveTask(taskId);
        notify('success', 'Task approved for packaging');
      } else if (action === 'reject') {
        await api.rejectTask(taskId);
        notify('warning', 'Task rejected');
      } else {
        const res = await api.regenerateTask(taskId);
        onSelectTask(res.task.id);
        notify('success', 'Task regenerated with fresh evidence');
      }
      await onRefresh();
    } catch (err: unknown) {
      notify('error', 'Action failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleGenerate}
        className="rounded-xl bg-[#11182B] border border-slate-800/90 p-6 space-y-5"
      >
        <div>
          <h2 className="text-lg font-semibold text-slate-100">AI Task Generation Pipeline</h2>
          <p className="text-sm text-slate-400 mt-1">
            Reads actual source and test files from the selected repository area, generates engineering tasks via Gemini, and verifies cited file evidence before saving.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-400 mb-1.5" htmlFor="gen-repo">
              Repository
            </label>
            <select
              id="gen-repo"
              value={activeRepo?.id || ''}
              onChange={(e) => onSelectRepo(e.target.value)}
              className="w-full rounded-lg bg-[#0B1020] border border-slate-700/80 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
            >
              {repositories.length === 0 && <option value="">No cloned repositories</option>}
              {repositories.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.owner}/{r.name} ({r.selected_branch} @ {r.selected_commit_sha.slice(0, 7)})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5" htmlFor="gen-area">
              Repository Area
            </label>
            <select
              id="gen-area"
              value={selectedArea}
              onChange={(e) => onSelectArea(e.target.value)}
              className="w-full rounded-lg bg-[#0B1020] border border-slate-700/80 px-3 py-2 text-sm font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
            >
              <option value="all">all</option>
              {(analysis?.areas || []).map((a) => (
                <option key={a.name} value={a.name}>
                  {a.name} ({a.fileCount})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5" htmlFor="gen-diff">
                Difficulty
              </label>
              <select
                id="gen-diff"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as 'easy' | 'medium' | 'hard')}
                className="w-full rounded-lg bg-[#0B1020] border border-slate-700/80 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5" htmlFor="gen-count">
                Count
              </label>
              <input
                id="gen-count"
                type="number"
                min={1}
                max={6}
                value={count}
                onChange={(e) => setCount(Math.min(6, Math.max(1, Number(e.target.value) || 1)))}
                className="w-full rounded-lg bg-[#0B1020] border border-slate-700/80 px-3 py-2 text-sm font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          <div className="text-xs text-slate-400 font-mono">
            {activeRepo
              ? `Provenance: ${activeRepo.url} · ${activeRepo.selected_branch} · ${activeRepo.selected_commit_sha.slice(0, 7)}`
              : 'Connect a repository first'}
          </div>
          <button
            type="submit"
            disabled={!activeRepo || generating}
            className="px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-sm font-medium text-white inline-flex items-center gap-2 whitespace-nowrap"
          >
            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Cpu className="h-4 w-4" />}
            <span>{generating ? 'Generating Tasks...' : 'Generate Tasks'}</span>
          </button>
        </div>
      </form>

      {/* Generated Tasks Queue */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-100">
            Generated Tasks ({repoTasks.length})
          </h3>
        </div>

        {repoTasks.length === 0 ? (
          <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-10 text-center text-sm text-slate-400">
            No tasks generated for this repository yet. Configure parameters above and click Generate Tasks.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {repoTasks.map((task) => {
              const isBusy = busyId === task.id;
              return (
                <div
                  key={task.id}
                  className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5 space-y-3"
                >
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono">
                        <span>{task.task_code}</span>
                        <span>·</span>
                        <span className="capitalize">{task.difficulty}</span>
                        <span>·</span>
                        <span>{task.commit_sha.slice(0, 7)}</span>
                        <span>·</span>
                        <StatusText status={task.status} />
                      </div>
                      <h4 className="text-base font-semibold text-slate-100">{task.title}</h4>
                      <p className="text-sm text-slate-300 line-clamp-2">{task.problem_statement}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectTask(task.id);
                          onNavigate('preview');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Edit / Preview</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleAction(task.id, 'regenerate')}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                        <span>Regenerate Task</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy || task.status === 'approved'}
                        onClick={() => handleAction(task.id, 'approve')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Approve Task</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy || task.status === 'rejected'}
                        onClick={() => handleAction(task.id, 'reject')}
                        className="px-3 py-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-500 text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Reject Task</span>
                      </button>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-800/70 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span>Verified files:</span>
                    <span className="font-mono text-indigo-300">
                      {task.relevant_files.join(', ')}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
