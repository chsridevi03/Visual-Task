import { AlertTriangle, Loader2, X } from 'lucide-react';
import type { PipelineProgressEvent } from '../types/factory';

interface PipelineBannerProps {
  event: PipelineProgressEvent | null;
  onDismiss: () => void;
}

export function PipelineBanner({ event, onDismiss }: PipelineBannerProps) {
  if (!event || (event.status !== 'running' && event.status !== 'error')) {
    return null;
  }

  const isError = event.status === 'error';
  const pct = Math.min(100, Math.max(0, event.progress || 0));

  return (
    <div
      className={`rounded-lg border px-4 py-3 ${
        isError
          ? 'bg-rose-950/30 border-rose-800/60 text-rose-200'
          : 'bg-indigo-950/30 border-indigo-800/60 text-slate-100'
      }`}
    >
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          {isError ? (
            <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
          ) : (
            <Loader2 className="h-4 w-4 text-indigo-400 animate-spin shrink-0" />
          )}
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">{event.message}</p>
            {event.detail && (
              <p className="text-xs text-slate-400 truncate mt-0.5">{event.detail}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {!isError && (
            <span className="font-mono text-xs tabular-nums text-indigo-300">{pct}%</span>
          )}
          <button
            type="button"
            onClick={onDismiss}
            className="text-slate-400 hover:text-slate-200 p-1 rounded"
            aria-label="Dismiss progress banner"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      {!isError && (
        <div className="mt-2.5 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-indigo-500 to-blue-500 transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </div>
  );
}
