import { useMemo, useState } from 'react';
import { Archive, Download, Eye, Search, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import type { GeneratedTask, NavSection } from '../types/factory';
import { StatusText } from '../components/StatusText';

interface GeneratedTasksPageProps {
  tasks: GeneratedTask[];
  onSelectTask: (taskId: string) => void;
  onRefresh: () => Promise<void>;
  onNavigate: (section: NavSection) => void;
  notify: (type: 'success' | 'error' | 'info' | 'warning', title: string, detail?: string) => void;
}

export function GeneratedTasksPage({
  tasks,
  onSelectTask,
  onRefresh,
  onNavigate,
  notify,
}: GeneratedTasksPageProps) {
  const [search, setSearch] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'date' | 'difficulty' | 'validation'>('date');

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    const diffWeight: Record<string, number> = { easy: 1, medium: 2, hard: 3 };
    const valWeight = (t: GeneratedTask) => {
      const s = t.latest_docker_validation?.test_status || 'none';
      if (s === 'passed') return 3;
      if (s === 'failed') return 1;
      return 2;
    };

    return tasks
      .filter((t) => {
        if (difficultyFilter !== 'all' && t.difficulty !== difficultyFilter) return false;
        if (statusFilter !== 'all' && t.status !== statusFilter) return false;
        if (q) {
          const hay = `${t.title} ${t.task_code} ${t.repo_url} ${t.commit_sha}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'difficulty') {
          return (diffWeight[b.difficulty] || 0) - (diffWeight[a.difficulty] || 0);
        }
        if (sortBy === 'validation') {
          return valWeight(b) - valWeight(a);
        }
        return b.created_at.localeCompare(a.created_at);
      });
  }, [tasks, search, difficultyFilter, statusFilter, sortBy]);

  const approvedCount = tasks.filter((t) => t.status === 'approved').length;

  async function handleDelete(task: GeneratedTask) {
    try {
      await api.deleteTask(task.id);
      await onRefresh();
      notify('info', `Deleted ${task.task_code}`);
    } catch (err: unknown) {
      notify('error', 'Failed to delete task', err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="h-4 w-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks, code, repo, or SHA..."
              className="w-full rounded-lg bg-[#0B1020] border border-slate-700/80 pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <select
            value={difficultyFilter}
            onChange={(e) => setDifficultyFilter(e.target.value)}
            className="rounded-lg bg-[#0B1020] border border-slate-700/80 px-3 py-2 text-xs text-slate-200"
          >
            <option value="all">All Difficulties</option>
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg bg-[#0B1020] border border-slate-700/80 px-3 py-2 text-xs text-slate-200"
          >
            <option value="all">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'date' | 'difficulty' | 'validation')}
            className="rounded-lg bg-[#0B1020] border border-slate-700/80 px-3 py-2 text-xs text-slate-200"
          >
            <option value="date">Sort by Date</option>
            <option value="difficulty">Sort by Difficulty</option>
            <option value="validation">Sort by Validation</option>
          </select>
        </div>

        <a
          href={approvedCount > 0 ? api.getApprovedCollectionDownloadUrl() : undefined}
          onClick={(e) => {
            if (approvedCount === 0) {
              e.preventDefault();
              notify('warning', 'No approved tasks', 'Approve at least one task to export a collection ZIP.');
            }
          }}
          className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${
            approvedCount > 0
              ? 'bg-indigo-600 hover:bg-indigo-500 text-white'
              : 'bg-slate-800 text-slate-400 cursor-not-allowed'
          }`}
        >
          <Archive className="h-4 w-4" />
          <span>Export Approved ZIP ({approvedCount})</span>
        </a>
      </div>

      <div className="rounded-xl bg-[#11182B] border border-slate-800/90 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            No generated tasks match the current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400 bg-[#0E1426]">
                  <th className="py-3 px-4 font-medium">Task</th>
                  <th className="py-3 px-4 font-medium">Repository / SHA</th>
                  <th className="py-3 px-4 font-medium">Difficulty</th>
                  <th className="py-3 px-4 font-medium">Review Status</th>
                  <th className="py-3 px-4 font-medium">Harbor / Validation</th>
                  <th className="py-3 px-4 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-sm">
                {filtered.map((task) => {
                  const valStatus = task.latest_docker_validation?.test_status || task.latest_package?.status || 'unvalidated';
                  return (
                    <tr key={task.id} className="hover:bg-slate-800/30">
                      <td className="py-3 px-4 max-w-sm">
                        <div className="font-medium text-slate-100 truncate">{task.title}</div>
                        <div className="font-mono text-xs text-slate-500 mt-0.5">{task.task_code}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-300">
                        <div className="truncate max-w-[200px]">{task.repo_url.replace('https://github.com/', '')}</div>
                        <div className="text-slate-500">{task.commit_sha.slice(0, 7)}</div>
                      </td>
                      <td className="py-3 px-4 capitalize text-xs text-slate-300">{task.difficulty}</td>
                      <td className="py-3 px-4">
                        <StatusText status={task.status} />
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={valStatus} />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectTask(task.id);
                              onNavigate('preview');
                            }}
                            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                            title="View task details"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <a
                            href={api.getSinglePackageDownloadUrl(task.id)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-indigo-300 hover:bg-slate-800"
                            title="Download Harbor ZIP"
                          >
                            <Download className="h-4 w-4" />
                          </a>
                          <button
                            type="button"
                            onClick={() => handleDelete(task)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                            title="Delete task"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
