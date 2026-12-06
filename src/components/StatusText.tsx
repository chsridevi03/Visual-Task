import { AlertCircle, CheckCircle2, Clock, Loader2, ShieldAlert, XCircle } from 'lucide-react';

interface StatusTextProps {
  status: string;
  label?: string;
}

export function StatusText({ status, label }: StatusTextProps) {
  const s = status.toLowerCase();
  const display = label || status.replace(/_/g, ' ');

  if (['ready', 'approved', 'passed', 'completed', 'validated', 'packaged'].includes(s)) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span className="capitalize">{display}</span>
      </span>
    );
  }

  if (['failed', 'error', 'rejected', 'invalid'].includes(s)) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-400 whitespace-nowrap">
        <XCircle className="h-3.5 w-3.5 shrink-0" />
        <span className="capitalize">{display}</span>
      </span>
    );
  }

  if (['unavailable', 'patch_ready_tests_not_run', 'packaged_cli_unavailable', 'warning'].includes(s)) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 whitespace-nowrap">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
        <span className="capitalize">{display}</span>
      </span>
    );
  }

  if (['cloning', 'running', 'building', 'generating', 'pending'].includes(s)) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 whitespace-nowrap">
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
        <span className="capitalize">{display}</span>
      </span>
    );
  }

  if (s === 'draft') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 whitespace-nowrap">
        <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        <span className="capitalize">{display}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 whitespace-nowrap">
      <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
      <span className="capitalize">{display}</span>
    </span>
  );
}
