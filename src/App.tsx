import { useCallback, useEffect, useState } from 'react';
import { Menu, RefreshCw } from 'lucide-react';
import { api } from './services/api';
import { useEventStream } from './hooks/useEventStream';
import type {
  DashboardStats,
  GeneratedTask,
  NavSection,
  PipelineProgressEvent,
  Repository,
  SystemCapabilities,
} from './types/factory';
import { Sidebar } from './components/Sidebar';
import { PipelineBanner } from './components/PipelineBanner';
import { ToastContainer, type ToastMessage } from './components/ToastContainer';
import { DashboardPage } from './pages/DashboardPage';
import { ConnectRepositoryPage } from './pages/ConnectRepositoryPage';
import { RepositoryAnalyzerPage } from './pages/RepositoryAnalyzerPage';
import { AiTaskGeneratorPage } from './pages/AiTaskGeneratorPage';
import { TaskPreviewPage } from './pages/TaskPreviewPage';
import { SolutionGeneratorPage } from './pages/SolutionGeneratorPage';
import { HarborPackageBuilderPage } from './pages/HarborPackageBuilderPage';
import { DockerValidatorPage } from './pages/DockerValidatorPage';
import { GeneratedTasksPage } from './pages/GeneratedTasksPage';
import { SettingsPage } from './pages/SettingsPage';

const SECTION_TITLES: Record<NavSection, string> = {
  dashboard: 'Dashboard',
  connect: 'Connect Repository',
  analyzer: 'Repository Analyzer',
  generator: 'AI Task Generator',
  preview: 'Task Preview',
  solution: 'Solution Generator',
  harbor: 'Harbor Package Builder',
  docker: 'Docker Validator',
  tasks: 'Generated Tasks',
  settings: 'Settings',
};

export default function App() {
  const [section, setSection] = useState<NavSection>('dashboard');
  const [mobileOpen, setMobileOpen] = useState(false);

  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [tasks, setTasks] = useState<GeneratedTask[]>([]);
  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(null);
  const [loading, setLoading] = useState(true);

  const [selectedRepoId, setSelectedRepoId] = useState('');
  const [selectedArea, setSelectedArea] = useState('all');
  const [selectedTaskId, setSelectedTaskId] = useState('');

  const [bannerEvent, setBannerEvent] = useState<PipelineProgressEvent | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback(
    (type: ToastMessage['type'], title: string, detail?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, type, title, detail }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 6000);
    },
    []
  );

  const refreshAll = useCallback(async () => {
    try {
      const [dashRes, reposRes, tasksRes] = await Promise.all([
        api.getDashboard(),
        api.getRepositories(),
        api.getTasks(),
      ]);
      setStats(dashRes);
      setRepositories(reposRes.repositories);
      setTasks(tasksRes.tasks);

      setSelectedRepoId((prev) => {
        if (prev && reposRes.repositories.some((r) => r.id === prev)) return prev;
        return reposRes.repositories[0]?.id || '';
      });
      setSelectedTaskId((prev) => {
        if (prev && tasksRes.tasks.some((t) => t.id === prev)) return prev;
        return tasksRes.tasks[0]?.id || '';
      });
    } catch (err: unknown) {
      notify('error', 'Failed to load workspace data', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [notify]);

  const refreshCapabilities = useCallback(async () => {
    try {
      const caps = await api.getCapabilities();
      setCapabilities(caps);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    refreshAll();
    refreshCapabilities();
  }, [refreshAll, refreshCapabilities]);

  const handleSseEvent = useCallback(
    (ev: PipelineProgressEvent) => {
      setBannerEvent(ev);
      if (ev.status === 'completed') {
        refreshAll();
        setTimeout(() => {
          setBannerEvent((cur) => (cur?.timestamp === ev.timestamp ? null : cur));
        }, 2500);
      }
    },
    [refreshAll]
  );

  const { connected, activeStages } = useEventStream(handleSseEvent);

  return (
    <div className="min-h-screen flex bg-[#0B1020] text-slate-100">
      <Sidebar
        active={section}
        onSelect={setSection}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        counts={{
          repos: repositories.length,
          tasks: tasks.length,
          packages: stats?.totalHarborPackages ?? 0,
        }}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-[#0B1020]/90 backdrop-blur-sm border-b border-slate-800/80 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline whitespace-nowrap">
                Visual Task Factory
              </span>
              <span className="text-slate-600 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-100 truncate">
                {SECTION_TITLES[section]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span
              className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-400 whitespace-nowrap"
              title="Server-Sent Events live connection"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  connected ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              <span>{connected ? 'Live Stream' : 'Reconnecting'}</span>
            </span>

            <button
              type="button"
              onClick={refreshAll}
              className="px-3 py-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-800 border border-slate-700/80 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-[1400px] w-full mx-auto space-y-6">
          <PipelineBanner event={bannerEvent} onDismiss={() => setBannerEvent(null)} />

          {section === 'dashboard' && (
            <DashboardPage
              stats={stats}
              loading={loading}
              activeStages={activeStages}
              onNavigate={setSection}
              onSelectRepo={setSelectedRepoId}
            />
          )}

          {section === 'connect' && (
            <ConnectRepositoryPage
              repositories={repositories}
              selectedRepoId={selectedRepoId}
              onSelectRepo={setSelectedRepoId}
              onRefresh={refreshAll}
              onNavigate={setSection}
              notify={notify}
            />
          )}

          {section === 'analyzer' && (
            <RepositoryAnalyzerPage
              repositories={repositories}
              selectedRepoId={selectedRepoId}
              onSelectRepo={setSelectedRepoId}
              selectedArea={selectedArea}
              onSelectArea={setSelectedArea}
              onNavigate={setSection}
              notify={notify}
            />
          )}

          {section === 'generator' && (
            <AiTaskGeneratorPage
              repositories={repositories}
              selectedRepoId={selectedRepoId}
              onSelectRepo={setSelectedRepoId}
              selectedArea={selectedArea}
              onSelectArea={setSelectedArea}
              tasks={tasks}
              onSelectTask={setSelectedTaskId}
              onRefresh={refreshAll}
              onNavigate={setSection}
              notify={notify}
            />
          )}

          {section === 'preview' && (
            <TaskPreviewPage
              tasks={tasks}
              selectedTaskId={selectedTaskId}
              onSelectTask={setSelectedTaskId}
              onRefresh={refreshAll}
              onNavigate={setSection}
              notify={notify}
            />
          )}

          {section === 'solution' && (
            <SolutionGeneratorPage
              tasks={tasks}
              selectedTaskId={selectedTaskId}
              onSelectTask={setSelectedTaskId}
              onRefresh={refreshAll}
              onNavigate={setSection}
              notify={notify}
            />
          )}

          {section === 'harbor' && (
            <HarborPackageBuilderPage
              tasks={tasks}
              selectedTaskId={selectedTaskId}
              onSelectTask={setSelectedTaskId}
              onRefresh={refreshAll}
              onNavigate={setSection}
              notify={notify}
            />
          )}

          {section === 'docker' && (
            <DockerValidatorPage
              tasks={tasks}
              selectedTaskId={selectedTaskId}
              onSelectTask={setSelectedTaskId}
              capabilities={capabilities}
              onRefresh={refreshAll}
              notify={notify}
            />
          )}

          {section === 'tasks' && (
            <GeneratedTasksPage
              tasks={tasks}
              onSelectTask={setSelectedTaskId}
              onRefresh={refreshAll}
              onNavigate={setSection}
              notify={notify}
            />
          )}

          {section === 'settings' && (
            <SettingsPage
              capabilities={capabilities}
              onRefreshCapabilities={refreshCapabilities}
            />
          )}
        </main>
      </div>

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
