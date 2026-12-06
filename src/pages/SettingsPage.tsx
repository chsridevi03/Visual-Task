import { RefreshCw } from 'lucide-react';
import type { SystemCapabilities } from '../types/factory';
import { StatusText } from '../components/StatusText';

interface SettingsPageProps {
  capabilities: SystemCapabilities | null;
  onRefreshCapabilities: () => Promise<void>;
}

export function SettingsPage({ capabilities, onRefreshCapabilities }: SettingsPageProps) {
  const rows = capabilities
    ? [
        { name: 'Gemini AI API', cap: capabilities.gemini },
        { name: 'Git CLI', cap: capabilities.git },
        { name: 'Python 3 AST Worker', cap: capabilities.python },
        { name: 'Docker Engine', cap: capabilities.docker },
        { name: 'Harbor CLI (v0.25.x)', cap: capabilities.harbor },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-6">
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">Runtime Environment & Tool Checks</h2>
            <p className="text-xs text-slate-400 mt-1">
              Live server verification of external integrations, CLI tools, and storage locations.
            </p>
          </div>
          <button
            type="button"
            onClick={onRefreshCapabilities}
            className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Re-check Runtime</span>
          </button>
        </div>

        <div className="divide-y divide-slate-800/70 mt-2">
          {rows.map((row) => (
            <div key={row.name} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="text-sm font-medium text-slate-100">{row.name}</div>
                <div className="text-xs text-slate-400 mt-0.5">{row.cap.detail}</div>
              </div>
              <div className="shrink-0">
                <StatusText
                  status={row.cap.available ? 'ready' : 'unavailable'}
                  label={row.cap.available ? row.cap.version || 'Available' : 'Unavailable'}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {capabilities && (
        <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-6 space-y-4">
          <h3 className="text-base font-semibold text-slate-100 border-b border-slate-800/80 pb-3">
            Storage & Local Execution Configuration
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="rounded-lg bg-[#0B1020] border border-slate-800 p-3.5">
              <div className="text-slate-400">SQLite Database Path</div>
              <div className="font-mono text-slate-200 mt-1 break-all">{capabilities.databasePath}</div>
            </div>
            <div className="rounded-lg bg-[#0B1020] border border-slate-800 p-3.5">
              <div className="text-slate-400">Artifacts Directory</div>
              <div className="font-mono text-slate-200 mt-1 break-all">{capabilities.artifactsDir}</div>
            </div>
          </div>

          <div className="rounded-lg bg-[#0B1020] border border-slate-800 p-4 text-xs text-slate-300 space-y-2">
            <p className="font-medium text-slate-100">Running Harbor CLI & Docker Engine Locally</p>
            <p>
              Environment secrets such as <span className="font-mono text-indigo-300">GEMINI_API_KEY</span> and{' '}
              <span className="font-mono text-indigo-300">GITHUB_TOKEN</span> are configured via server environment variables or the AI Studio Secrets panel.
            </p>
            <p className="font-mono text-slate-400">
              pip install -r requirements.txt && docker compose up --build
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
