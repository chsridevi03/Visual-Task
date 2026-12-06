import { useEffect, useState } from 'react';
import { Container, Loader2, Play, ShieldAlert } from 'lucide-react';
import { api } from '../services/api';
import type { DockerValidationResult, GeneratedTask, SystemCapabilities } from '../types/factory';
import { StatusText } from '../components/StatusText';

interface DockerValidatorPageProps {
  tasks: GeneratedTask[];
  selectedTaskId: string;
  onSelectTask: (taskId: string) => void;
  capabilities: SystemCapabilities | null;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info' | 'warning', title: string, detail?: string) => void;
}

export function DockerValidatorPage({
  tasks,
  selectedTaskId,
  onSelectTask,
  capabilities,
  onRefresh,
  notify,
}: DockerValidatorPageProps) {
  const activeTask = tasks.find((t) => t.id === selectedTaskId) || tasks[0] || null;
  const [validations, setValidations] = useState<DockerValidationResult[]>([]);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!activeTask) {
      setValidations([]);
      return;
    }
    api
      .getDockerValidations(activeTask.id)
      .then((res) => setValidations(res.validations))
      .catch(() => setValidations([]));
  }, [activeTask?.id]);

  async function handleValidate() {
    if (!activeTask) return;
    setRunning(true);
    try {
      const res = await api.runDockerValidation(activeTask.id);
      setValidations((prev) => [res.validation, ...prev]);
      await onRefresh();
      if (res.validation.test_status === 'passed') {
        notify('success', 'Docker validation passed', `${activeTask.task_code} (${res.validation.execution_time_ms}ms)`);
      } else if (res.validation.build_status === 'unavailable') {
        notify('warning', 'Docker Engine unavailable', res.validation.error_message || 'Cannot reach Docker daemon.');
      } else {
        notify('error', 'Docker validation failed', res.validation.error_message || 'Container test run failed.');
      }
    } catch (err: unknown) {
      notify('error', 'Validation failed', err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  const latest = validations[0] || null;

  return (
    <div className="space-y-6">
      {capabilities && !capabilities.docker.available && (
        <div className="rounded-xl bg-amber-950/30 border border-amber-800/60 p-4 flex items-start gap-3">
          <ShieldAlert className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-sm text-amber-100">
            <p className="font-medium">Docker Engine Unavailable in Current Runtime</p>
            <p className="text-xs text-amber-200/80 mt-1">{capabilities.docker.detail}</p>
            <p className="text-xs text-amber-200/80 mt-1">
              Running validation now will capture an honest diagnostic log and exact local Docker commands without faking results. For live container execution, run via <span className="font-mono">docker compose up</span> or VS Code on a Docker-enabled host.
            </p>
          </div>
        </div>
      )}

      <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-xs font-medium text-slate-400" htmlFor="docker-task-select">
            Task Package:
          </label>
          <select
            id="docker-task-select"
            value={activeTask?.id || ''}
            onChange={(e) => onSelectTask(e.target.value)}
            className="max-w-md rounded-lg bg-[#0B1020] border border-slate-700/80 px-3 py-2 text-sm text-slate-100"
          >
            {tasks.length === 0 && <option value="">No tasks available</option>}
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.task_code} — {t.title}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          disabled={!activeTask || running}
          onClick={handleValidate}
          className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-medium text-white inline-flex items-center gap-2 whitespace-nowrap"
        >
          {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          <span>{running ? 'Running Container Validation...' : 'Run Docker Validation'}</span>
        </button>
      </div>

      {!activeTask ? (
        <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-10 text-center text-sm text-slate-400">
          Select a task to validate its Harbor package inside an isolated Docker container.
        </div>
      ) : !latest ? (
        <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-10 text-center space-y-3">
          <Container className="h-8 w-8 text-blue-400 mx-auto" />
          <p className="text-sm text-slate-300">
            Executes container build and verification tests with{' '}
            <span className="font-mono text-indigo-300">--network=none --cap-drop=ALL --memory=1024m --cpus=1</span> and zero host secrets.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-4">
              <div className="text-xs text-slate-400">Build Status</div>
              <div className="mt-2">
                <StatusText status={latest.build_status} />
              </div>
            </div>
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-4">
              <div className="text-xs text-slate-400">Container Status</div>
              <div className="mt-2">
                <StatusText status={latest.container_status} />
              </div>
            </div>
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-4">
              <div className="text-xs text-slate-400">Test Status</div>
              <div className="mt-2">
                <StatusText status={latest.test_status} />
              </div>
            </div>
            <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-4">
              <div className="text-xs text-slate-400">Execution Time / Exit</div>
              <div className="mt-2 font-mono text-sm tabular-nums text-slate-100">
                {latest.execution_time_ms} ms · exit {latest.exit_code ?? 'N/A'}
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
              <h3 className="text-sm font-semibold text-slate-100">Validation Logs ({latest.image_tag})</h3>
              <span className="font-mono text-xs text-slate-400 truncate max-w-md">{latest.log_path}</span>
            </div>
            <pre className="max-h-[420px] overflow-auto rounded-lg bg-[#0B1020] border border-slate-800 p-4 font-mono text-xs text-slate-200 whitespace-pre-wrap">
              {latest.logs}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
