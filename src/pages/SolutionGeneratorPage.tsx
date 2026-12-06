import { useEffect, useState } from 'react';
import { CheckCircle2, FolderGit2, Loader2, Package, Play, XCircle } from 'lucide-react';
import { api } from '../services/api';
import type { GeneratedTask, NavSection, ReferenceSolution } from '../types/factory';
import { StatusText } from '../components/StatusText';

interface SolutionGeneratorPageProps {
  tasks: GeneratedTask[];
  selectedTaskId: string;
  onSelectTask: (taskId: string) => void;
  onRefresh: () => Promise<void>;
  onNavigate: (section: NavSection) => void;
  notify: (type: 'success' | 'error' | 'info' | 'warning', title: string, detail?: string) => void;
}

export function SolutionGeneratorPage({
  tasks,
  selectedTaskId,
  onSelectTask,
  onRefresh,
  onNavigate,
  notify,
}: SolutionGeneratorPageProps) {
  const activeTask = tasks.find((t) => t.id === selectedTaskId) || tasks[0] || null;
  const [solution, setSolution] = useState<ReferenceSolution | null>(null);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (!activeTask) {
      setSolution(null);
      return;
    }
    api
      .getSolution(activeTask.id)
      .then((res) => setSolution(res.solution))
      .catch(() => setSolution(null));
  }, [activeTask?.id]);

  async function handleGenerate() {
    if (!activeTask) return;
    setGenerating(true);
    try {
      const res = await api.generateSolution(activeTask.id);
      setSolution(res.solution);
      await onRefresh();
      if (res.solution.tests_executed && res.solution.tests_passed) {
        notify('success', 'Reference solution passed tests', `Saved patch for ${activeTask.task_code}`);
      } else if (res.solution.tests_executed) {
        notify('warning', 'Reference patch saved; tests failed', `Exit code ${res.solution.test_exit_code}`);
      } else {
        notify('info', 'Reference patch saved in worktree', 'Host test runner unavailable; validate via Docker.');
      }
    } catch (err: unknown) {
      notify('error', 'Solution generation failed', err instanceof Error ? err.message : String(err));
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <label className="text-xs font-medium text-slate-400" htmlFor="sol-task-select">
            Task:
          </label>
          <select
            id="sol-task-select"
            value={activeTask?.id || ''}
            onChange={(e) => onSelectTask(e.target.value)}
            className="max-w-md rounded-lg bg-[#0B1020] border border-slate-700/80 px-3 py-2 text-sm text-slate-100"
          >
            {tasks.length === 0 && <option value="">No tasks available</option>}
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                [{t.status}] {t.task_code} — {t.title}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={!activeTask || generating}
            onClick={handleGenerate}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-medium text-white inline-flex items-center gap-2 whitespace-nowrap"
          >
            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            <span>{generating ? 'Working in Git Worktree...' : 'Generate Reference Solution'}</span>
          </button>
          {solution && (
            <button
              type="button"
              onClick={() => onNavigate('harbor')}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Package className="h-4 w-4" />
              <span>Build Harbor Package</span>
            </button>
          )}
        </div>
      </div>

      {!activeTask ? (
        <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-10 text-center text-sm text-slate-400">
          Generate or select a task first to synthesize its reference solution.
        </div>
      ) : !solution ? (
        <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-10 text-center space-y-3">
          <FolderGit2 className="h-8 w-8 text-indigo-400 mx-auto" />
          <p className="text-sm text-slate-300">
            Creates an isolated <span className="font-mono">git worktree</span> at commit{' '}
            <span className="font-mono text-indigo-300">{activeTask.commit_sha.slice(0, 7)}</span>, applies the proposed implementation, runs available tests, and persists the resulting diff patch.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Status Summary */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-4">
              <div className="text-xs text-slate-400">Solution Status</div>
              <div className="mt-2">
                <StatusText status={solution.status} />
              </div>
            </div>
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-4">
              <div className="text-xs text-slate-400">Tests Executed</div>
              <div className="mt-2 font-mono text-sm text-slate-100">
                {solution.tests_executed ? (solution.tests_passed ? 'Yes · Passed' : `Yes · Exit ${solution.test_exit_code}`) : 'Not run on host'}
              </div>
            </div>
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-4">
              <div className="text-xs text-slate-400">Modified Files</div>
              <div className="mt-2 font-mono text-sm text-slate-100 tabular-nums">
                {solution.modified_files.length} file(s)
              </div>
            </div>
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-4">
              <div className="text-xs text-slate-400">Patch Artifact</div>
              <div className="mt-2 font-mono text-xs text-indigo-300 truncate" title={solution.patch_path}>
                {solution.patch_path}
              </div>
            </div>
          </div>

          {/* Criteria Evaluation */}
          {solution.criteria_evaluation.length > 0 && (
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
              <h3 className="text-sm font-semibold text-slate-100 border-b border-slate-800/80 pb-3">
                Acceptance Criteria Comparison
              </h3>
              <div className="divide-y divide-slate-800/60 mt-2">
                {solution.criteria_evaluation.map((item, idx) => (
                  <div key={idx} className="py-3 flex items-start gap-3">
                    {item.addressed ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className="text-sm text-slate-200">{item.criterion}</p>
                      <p className="text-xs text-slate-400 mt-0.5">{item.notes}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Patch Diff & Test Output */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
              <h3 className="text-sm font-semibold text-slate-100 border-b border-slate-800/80 pb-3">
                Saved Git Diff Patch
              </h3>
              <pre className="mt-3 max-h-96 overflow-auto rounded-lg bg-[#0B1020] border border-slate-800 p-4 font-mono text-xs text-slate-200 whitespace-pre-wrap">
                {solution.patch_content || '(Empty diff)'}
              </pre>
            </div>

            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
              <h3 className="text-sm font-semibold text-slate-100 border-b border-slate-800/80 pb-3">
                Test Runner Output ({solution.test_command})
              </h3>
              <pre className="mt-3 max-h-96 overflow-auto rounded-lg bg-[#0B1020] border border-slate-800 p-4 font-mono text-xs text-slate-300 whitespace-pre-wrap">
                {solution.test_output}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
