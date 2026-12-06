import { useEffect, useState } from 'react';
import { Container, Download, Loader2, Package } from 'lucide-react';
import { api } from '../services/api';
import type { GeneratedTask, HarborPackage, NavSection } from '../types/factory';
import { StatusText } from '../components/StatusText';

interface HarborPackageBuilderPageProps {
  tasks: GeneratedTask[];
  selectedTaskId: string;
  onSelectTask: (taskId: string) => void;
  onRefresh: () => Promise<void>;
  onNavigate: (section: NavSection) => void;
  notify: (type: 'success' | 'error' | 'info' | 'warning', title: string, detail?: string) => void;
}

export function HarborPackageBuilderPage({
  tasks,
  selectedTaskId,
  onSelectTask,
  onRefresh,
  onNavigate,
  notify,
}: HarborPackageBuilderPageProps) {
  const activeTask = tasks.find((t) => t.id === selectedTaskId) || tasks[0] || null;
  const [pkg, setPkg] = useState<HarborPackage | null>(null);
  const [building, setBuilding] = useState(false);

  useEffect(() => {
    if (!activeTask) {
      setPkg(null);
      return;
    }
    api
      .getHarborPackage(activeTask.id)
      .then((res) => setPkg(res.harbor_package))
      .catch(() => setPkg(null));
  }, [activeTask?.id]);

  async function handleBuild() {
    if (!activeTask) return;
    setBuilding(true);
    try {
      const res = await api.buildHarborPackage(activeTask.id);
      setPkg(res.harbor_package);
      await onRefresh();
      if (res.harbor_package.cli_validated) {
        notify('success', 'Harbor package built & CLI validated', res.harbor_package.harbor_version_detected || 'v0.25.x');
      } else {
        notify(
          'warning',
          'Harbor v0.25.x package created',
          'TOML & directory structure validated; Harbor CLI is not installed in this container.'
        );
      }
    } catch (err: unknown) {
      notify('error', 'Harbor packaging failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBuilding(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-xs font-medium text-slate-400" htmlFor="harbor-task-select">
            Task:
          </label>
          <select
            id="harbor-task-select"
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

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!activeTask || building}
            onClick={handleBuild}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-medium text-white inline-flex items-center gap-2 whitespace-nowrap"
          >
            {building ? <Loader2 className="h-4 w-4 animate-spin" /> : <Package className="h-4 w-4" />}
            <span>{building ? 'Building Harbor Package...' : 'Build Harbor v0.25.x Package'}</span>
          </button>

          {pkg && activeTask && (
            <>
              <a
                href={api.getSinglePackageDownloadUrl(activeTask.id)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 inline-flex items-center gap-2 whitespace-nowrap"
              >
                <Download className="h-4 w-4" />
                <span>Download ZIP</span>
              </a>
              <button
                type="button"
                onClick={() => onNavigate('docker')}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white inline-flex items-center gap-2 whitespace-nowrap"
              >
                <Container className="h-4 w-4" />
                <span>Run Docker Validator</span>
              </button>
            </>
          )}
        </div>
      </div>

      {!activeTask ? (
        <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-10 text-center text-sm text-slate-400">
          Select a generated task to build its standardized Harbor v0.25.x task package.
        </div>
      ) : !pkg ? (
        <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-10 text-center space-y-3">
          <Package className="h-8 w-8 text-indigo-400 mx-auto" />
          <p className="text-sm text-slate-300">
            Generates <span className="font-mono text-indigo-300">task.toml</span>,{' '}
            <span className="font-mono text-indigo-300">instruction.md</span>,{' '}
            <span className="font-mono text-indigo-300">environment/Dockerfile</span>,{' '}
            <span className="font-mono text-indigo-300">tests/test.sh</span>, and{' '}
            <span className="font-mono text-indigo-300">solution/solve.sh</span> verified against Harbor v0.25.x.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-4">
              <div className="text-xs text-slate-400">Package Status</div>
              <div className="mt-2">
                <StatusText status={pkg.status} />
              </div>
            </div>
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-4">
              <div className="text-xs text-slate-400">Harbor CLI Detected</div>
              <div className="mt-2 font-mono text-sm text-slate-100">
                {pkg.cli_available ? pkg.harbor_version_detected : 'Not installed on host'}
              </div>
            </div>
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-4">
              <div className="text-xs text-slate-400">TOML & Layout Check</div>
              <div className="mt-2">
                <StatusText status={pkg.schema_valid ? 'passed' : 'failed'} label={pkg.schema_valid ? 'Valid v0.25.x' : 'Invalid'} />
              </div>
            </div>
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-4">
              <div className="text-xs text-slate-400">Package Files</div>
              <div className="mt-2 font-mono text-sm text-slate-100 tabular-nums">
                {pkg.files.length} files
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
              <h3 className="text-sm font-semibold text-slate-100">Validation Output & Package Manifest</h3>
              <span className="font-mono text-xs text-slate-400 truncate max-w-md">{pkg.package_dir}</span>
            </div>
            <pre className="rounded-lg bg-[#0B1020] border border-slate-800 p-3.5 font-mono text-xs text-slate-300 whitespace-pre-wrap">
              {pkg.validation_output}
            </pre>
            <div className="flex flex-wrap gap-2 text-xs font-mono text-indigo-300 pt-1">
              {pkg.files.map((f) => (
                <span key={f} className="px-2.5 py-1 rounded bg-slate-800/70">
                  {f}
                </span>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
              <h3 className="text-sm font-semibold text-slate-100 border-b border-slate-800/80 pb-3">
                task.toml
              </h3>
              <pre className="mt-3 max-h-96 overflow-auto rounded-lg bg-[#0B1020] border border-slate-800 p-4 font-mono text-xs text-slate-200 whitespace-pre-wrap">
                {pkg.task_toml_content}
              </pre>
            </div>

            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
              <h3 className="text-sm font-semibold text-slate-100 border-b border-slate-800/80 pb-3">
                instruction.md
              </h3>
              <pre className="mt-3 max-h-96 overflow-auto rounded-lg bg-[#0B1020] border border-slate-800 p-4 font-mono text-xs text-slate-200 whitespace-pre-wrap">
                {pkg.instruction_md_content}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
