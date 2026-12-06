import { ArrowRight, CheckCircle2, FolderGit2, Layers, XCircle } from 'lucide-react';
import type { DashboardStats, NavSection, PipelineProgressEvent } from '../types/factory';
import { StatusText } from '../components/StatusText';

interface DashboardPageProps {
  stats: DashboardStats | null;
  loading: boolean;
  activeStages: Record<string, PipelineProgressEvent>;
  onNavigate: (section: NavSection) => void;
  onSelectRepo: (repoId: string) => void;
}

export function DashboardPage({
  stats,
  loading,
  activeStages,
  onNavigate,
  onSelectRepo,
}: DashboardPageProps) {
  if (loading && !stats) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-[#11182B] border border-slate-800/80 animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-[#11182B] border border-slate-800/80 animate-pulse" />
      </div>
    );
  }

  const totalRepos = stats?.totalRepositories ?? 0;
  const totalTasks = stats?.totalTasksGenerated ?? 0;
  const passed = stats?.successfulValidations ?? 0;
  const failed = stats?.failedValidations ?? 0;

  const difficulties = ['easy', 'medium', 'hard'].map((d) => ({
    label: d,
    count: stats?.tasksByDifficulty.find((item) => item.difficulty === d)?.count ?? 0,
  }));
  const maxDiff = Math.max(1, ...difficulties.map((d) => d.count));

  const statuses = ['draft', 'approved', 'rejected'].map((s) => ({
    label: s,
    count: stats?.tasksByStatus.find((item) => item.status === s)?.count ?? 0,
  }));
  const maxStatus = Math.max(1, ...statuses.map((s) => s.count));

  const stageEntries = Object.values(activeStages).slice(0, 4);

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Repositories Connected</span>
            <FolderGit2 className="h-4 w-4 text-indigo-400" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="font-mono text-3xl font-semibold tabular-nums text-slate-50">
              {totalRepos}
            </span>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {stats?.readyRepositories ?? 0} ready
            </span>
          </div>
        </div>

        <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Tasks Generated</span>
            <Layers className="h-4 w-4 text-blue-400" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="font-mono text-3xl font-semibold tabular-nums text-slate-50">
              {totalTasks}
            </span>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {stats?.approvedTasks ?? 0} approved
            </span>
          </div>
        </div>

        <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Successful Validations</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="font-mono text-3xl font-semibold tabular-nums text-emerald-400">
              {passed}
            </span>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {stats?.totalHarborPackages ?? 0} packaged
            </span>
          </div>
        </div>

        <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Failed Validations</span>
            <XCircle className="h-4 w-4 text-rose-400" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="font-mono text-3xl font-semibold tabular-nums text-rose-400">
              {failed}
            </span>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {stats?.unavailableValidations ?? 0} host blocked
            </span>
          </div>
        </div>
      </div>

      {/* Charts + Pipeline Status */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-3.5">
            <div>
              <h2 className="text-base font-semibold text-slate-100">Task Distribution</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Live breakdown from SQLite across difficulty and review status
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('generator')}
              className="text-xs font-medium text-indigo-400 hover:text-indigo-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>Generate Tasks</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 pt-5">
            <div className="space-y-3.5">
              <p className="text-xs font-medium text-slate-400">By Difficulty</p>
              {difficulties.map((item) => (
                <div key={item.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="capitalize text-slate-300">{item.label}</span>
                    <span className="font-mono tabular-nums text-slate-400">{item.count}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-800/90 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-indigo-500 transition-all duration-300"
                      style={{ width: `${(item.count / maxDiff) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-3.5">
              <p className="text-xs font-medium text-slate-400">By Review Status</p>
              {statuses.map((item) => {
                const barColor =
                  item.label === 'approved'
                    ? 'bg-emerald-500'
                    : item.label === 'rejected'
                    ? 'bg-rose-500'
                    : 'bg-blue-500';
                return (
                  <div key={item.label} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="capitalize text-slate-300">{item.label}</span>
                      <span className="font-mono tabular-nums text-slate-400">{item.count}</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-800/90 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${barColor} transition-all duration-300`}
                        style={{ width: `${(item.count / maxStatus) * 100}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Live Pipeline Stage Progress */}
        <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5 flex flex-col">
          <div className="border-b border-slate-800/80 pb-3.5">
            <h2 className="text-base font-semibold text-slate-100">Task Generation Progress</h2>
            <p className="text-xs text-slate-400 mt-0.5">Real-time worker stage updates</p>
          </div>

          <div className="flex-1 pt-4 space-y-3">
            {stageEntries.length === 0 ? (
              <div className="py-6 text-center">
                <p className="text-sm text-slate-400">No active pipeline runs in this session.</p>
                <button
                  type="button"
                  onClick={() => onNavigate('connect')}
                  className="mt-3 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
                >
                  Connect First Repository
                </button>
              </div>
            ) : (
              stageEntries.map((ev) => (
                <div key={ev.type} className="py-2 border-b border-slate-800/60 last:border-b-0">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-200 truncate">{ev.message}</span>
                    <span className="font-mono tabular-nums text-slate-400 shrink-0">
                      {ev.progress ?? 0}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        ev.status === 'error'
                          ? 'bg-rose-500'
                          : ev.status === 'completed'
                          ? 'bg-emerald-500'
                          : 'bg-blue-500'
                      }`}
                      style={{ width: `${ev.progress ?? 0}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Repository Processing Status & Recent Activity */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-3.5">
            <h2 className="text-base font-semibold text-slate-100">Repository Processing Status</h2>
            <button
              type="button"
              onClick={() => onNavigate('connect')}
              className="text-xs font-medium text-indigo-400 hover:text-indigo-300 whitespace-nowrap"
            >
              Manage Repositories
            </button>
          </div>

          {!stats || stats.repositories.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-slate-400">
                No GitHub repositories connected yet. Clone a repository to begin.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('connect')}
                className="mt-3 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
              >
                Connect Repository
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto pt-2">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                    <th className="py-2.5 pr-3 font-medium">Repository</th>
                    <th className="py-2.5 px-3 font-medium">Branch / SHA</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 pl-3 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-sm">
                  {stats.repositories.map((repo) => (
                    <tr key={repo.id} className="hover:bg-slate-800/30">
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-200">
                          {repo.owner}/{repo.name}
                        </div>
                        <div className="text-xs text-slate-500">
                          {repo.primary_language || 'Detecting'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-300">
                        <div>{repo.selected_branch}</div>
                        <div className="text-slate-500">
                          {repo.selected_commit_sha ? repo.selected_commit_sha.slice(0, 7) : '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusText status={repo.status} />
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectRepo(repo.id);
                            onNavigate('analyzer');
                          }}
                          className="text-xs font-medium text-indigo-400 hover:text-indigo-300 whitespace-nowrap"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
          <div className="border-b border-slate-800/80 pb-3.5">
            <h2 className="text-base font-semibold text-slate-100">Recent Activity</h2>
          </div>

          {!stats || stats.recentActivity.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-400">
              Activity logs will appear here as repositories are cloned, analyzed, and packaged.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/60 max-h-80 overflow-y-auto pt-1">
              {stats.recentActivity.map((act) => (
                <div key={act.id} className="py-3 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <StatusText status={act.level} label={act.category.replace(/_/g, ' ')} />
                    </div>
                    <p className="text-sm text-slate-200 mt-1">{act.message}</p>
                    {act.detail && (
                      <p className="text-xs text-slate-400 mt-0.5 break-words">{act.detail}</p>
                    )}
                  </div>
                  <span className="font-mono text-xs tabular-nums text-slate-500 shrink-0">
                    {new Date(act.created_at).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
