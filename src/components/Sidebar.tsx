import {
  Activity,
  Box,
  CheckSquare,
  Container,
  Cpu,
  FolderGit2,
  GitBranch,
  LayoutDashboard,
  Package,
  SearchCode,
  Settings,
  X,
} from 'lucide-react';
import type { NavSection } from '../types/factory';

interface SidebarProps {
  active: NavSection;
  onSelect: (section: NavSection) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  counts: {
    repos: number;
    tasks: number;
    packages: number;
  };
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'connect', label: 'Connect Repository', icon: GitBranch },
  { id: 'analyzer', label: 'Repository Analyzer', icon: SearchCode },
  { id: 'generator', label: 'AI Task Generator', icon: Cpu },
  { id: 'preview', label: 'Task Preview', icon: CheckSquare },
  { id: 'solution', label: 'Solution Generator', icon: FolderGit2 },
  { id: 'harbor', label: 'Harbor Package Builder', icon: Package },
  { id: 'docker', label: 'Docker Validator', icon: Container },
  { id: 'tasks', label: 'Generated Tasks', icon: Activity },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({
  active,
  onSelect,
  mobileOpen,
  onCloseMobile,
  counts,
}: SidebarProps) {
  const navContent = (
    <div className="flex h-full flex-col bg-[#0E1426] border-r border-slate-800/90">
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <Box className="h-4 w-4" />
          </div>
          <span className="font-semibold text-[15px] tracking-tight text-slate-100 whitespace-nowrap truncate">
            Visual Task Factory
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          let countNum: number | null = null;
          if (item.id === 'connect' && counts.repos > 0) countNum = counts.repos;
          if (item.id === 'tasks' && counts.tasks > 0) countNum = counts.tasks;
          if (item.id === 'harbor' && counts.packages > 0) countNum = counts.packages;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelect(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-indigo-400' : 'text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {countNum !== null && (
                <span className="font-mono text-xs tabular-nums text-slate-400 shrink-0">
                  {countNum}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-4 py-3 border-t border-slate-800/80 text-xs text-slate-500">
        <span>Innodata AI Hackathon · Harbor v0.25.x</span>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-64 shrink-0 h-screen sticky top-0">
        {navContent}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-64 max-w-[82vw] h-full z-10">{navContent}</aside>
        </div>
      )}
    </>
  );
}
