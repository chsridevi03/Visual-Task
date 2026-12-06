import { useEffect, useState } from 'react';
import { ExternalLink, GitBranch, GitCommit, Loader2, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import type { NavSection, Repository, RepositoryCommit } from '../types/factory';
import { StatusText } from '../components/StatusText';

const APPROVED_PRESETS = [
  { label: 'pallets/click', url: 'https://github.com/pallets/click', lang: 'Python' },
  { label: 'colinhacks/zod', url: 'https://github.com/colinhacks/zod', lang: 'TypeScript' },
  { label: 'open-source-parsers/jsoncpp', url: 'https://github.com/open-source-parsers/jsoncpp', lang: 'C++' },
];

interface ConnectRepositoryPageProps {
  repositories: Repository[];
  selectedRepoId: string;
  onSelectRepo: (repoId: string) => void;
  onRefresh: () => Promise<void>;
  onNavigate: (section: NavSection) => void;
  notify: (type: 'success' | 'error' | 'info' | 'warning', title: string, detail?: string) => void;
}

export function ConnectRepositoryPage({
  repositories,
  selectedRepoId,
  onSelectRepo,
  onRefresh,
  onNavigate,
  notify,
}: ConnectRepositoryPageProps) {
  const [urlInput, setUrlInput] = useState('https://github.com/pallets/click');
  const [cloning, setCloning] = useState(false);
  const [branches, setBranches] = useState<string[]>([]);
  const [commits, setCommits] = useState<RepositoryCommit[]>([]);
  const [selectedBranch, setSelectedBranch] = useState('');
  const [checkingOut, setCheckingOut] = useState(false);

  const activeRepo = repositories.find((r) => r.id === selectedRepoId) || repositories[0] || null;

  useEffect(() => {
    if (!activeRepo) {
      setCommits([]);
      setBranches([]);
      return;
    }
    setSelectedBranch(activeRepo.selected_branch);
    api
      .getCommits(activeRepo.id)
      .then((res) => {
        setCommits(res.commits);
        const branchSet = Array.from(
          new Set([activeRepo.default_branch, activeRepo.selected_branch, ...res.commits.map((c) => c.branch)])
        ).filter(Boolean);
        setBranches(branchSet);
      })
      .catch(() => {
        setCommits([]);
      });
  }, [activeRepo?.id, activeRepo?.selected_commit_sha]);

  async function handleClone(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!/^https:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+(\.git)?\/?$/.test(trimmed)) {
      notify('error', 'Invalid GitHub URL', 'Enter a valid public https://github.com/owner/repo URL.');
      return;
    }

    setCloning(true);
    try {
      const res = await api.connectRepository(trimmed);
      onSelectRepo(res.repository.id);
      setBranches(res.branches);
      setCommits(res.commits);
      setSelectedBranch(res.repository.selected_branch);
      await onRefresh();
      notify(
        'success',
        `Cloned ${res.repository.owner}/${res.repository.name}`,
        `Checked out ${res.repository.selected_branch} @ ${res.repository.selected_commit_sha.slice(0, 7)}`
      );
    } catch (err: unknown) {
      notify('error', 'Repository clone failed', err instanceof Error ? err.message : String(err));
    } finally {
      setCloning(false);
    }
  }

  async function handleCheckout(branch: string, commitSha?: string) {
    if (!activeRepo) return;
    setCheckingOut(true);
    try {
      const res = await api.checkoutRef(activeRepo.id, branch, commitSha);
      setBranches(res.branches);
      setCommits(res.commits);
      setSelectedBranch(res.repository.selected_branch);
      await onRefresh();
      notify(
        'success',
        'Checked out repository reference',
        `${res.repository.selected_branch} @ ${res.repository.selected_commit_sha.slice(0, 7)}`
      );
    } catch (err: unknown) {
      notify('error', 'Checkout failed', err instanceof Error ? err.message : String(err));
    } finally {
      setCheckingOut(false);
    }
  }

  async function handleDelete(repoId: string, name: string) {
    try {
      await api.deleteRepository(repoId);
      await onRefresh();
      notify('info', `Removed ${name}`);
    } catch (err: unknown) {
      notify('error', 'Failed to remove repository', err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-6">
        <h2 className="text-lg font-semibold text-slate-100">Connect Public GitHub Repository</h2>
        <p className="text-sm text-slate-400 mt-1">
          Clone a real repository, inspect branches and commit history, and pin an exact commit SHA for reproducible task generation.
        </p>

        <form onSubmit={handleClone} className="mt-5 flex flex-col sm:flex-row gap-3">
          <input
            type="url"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://github.com/owner/repository"
            required
            className="flex-1 rounded-lg bg-[#0B1020] border border-slate-700/80 px-4 py-2.5 text-sm font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            disabled={cloning}
            className="px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-sm font-medium text-white inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            {cloning ? <Loader2 className="h-4 w-4 animate-spin" /> : <GitBranch className="h-4 w-4" />}
            <span>{cloning ? 'Cloning Repository...' : 'Clone Repository'}</span>
          </button>
        </form>

        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span>Hackathon presets:</span>
          {APPROVED_PRESETS.map((preset) => (
            <button
              key={preset.url}
              type="button"
              onClick={() => setUrlInput(preset.url)}
              className="px-3 py-1.5 rounded-md bg-slate-800/70 hover:bg-slate-800 text-slate-200 border border-slate-700/70 transition-colors whitespace-nowrap"
            >
              {preset.label} · {preset.lang}
            </button>
          ))}
        </div>
      </div>

      {/* Connected Repositories List */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
          <h3 className="text-sm font-semibold text-slate-100 border-b border-slate-800/80 pb-3">
            Connected Repositories ({repositories.length})
          </h3>
          {repositories.length === 0 ? (
            <p className="text-sm text-slate-400 py-6 text-center">
              No repositories cloned yet. Use the form above to clone a repository.
            </p>
          ) : (
            <div className="divide-y divide-slate-800/60 mt-2">
              {repositories.map((repo) => {
                const isSelected = activeRepo?.id === repo.id;
                return (
                  <div
                    key={repo.id}
                    className={`py-3 px-2 rounded-lg transition-colors ${
                      isSelected ? 'bg-indigo-500/10' : 'hover:bg-slate-800/30'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectRepo(repo.id)}
                        className="text-left min-w-0 flex-1"
                      >
                        <div className="font-medium text-sm text-slate-100 truncate">
                          {repo.owner}/{repo.name}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-slate-400 mt-1 font-mono">
                          <span>{repo.selected_branch}</span>
                          <span>·</span>
                          <span>{repo.selected_commit_sha.slice(0, 7) || 'pending'}</span>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(repo.id, `${repo.owner}/${repo.name}`)}
                        className="p-1.5 text-slate-500 hover:text-rose-400 rounded"
                        title="Delete local clone"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-2 flex items-center justify-between">
                      <StatusText status={repo.status} />
                      <a
                        href={repo.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-slate-400 hover:text-slate-200 inline-flex items-center gap-1"
                      >
                        <span>GitHub</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Branch & Commit Provenance */}
        <div className="lg:col-span-2 rounded-xl bg-[#11182B] border border-slate-800/90 p-5">
          {!activeRepo ? (
            <div className="py-12 text-center text-sm text-slate-400">
              Select or clone a repository to inspect its branches and commit history.
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-100">
                    {activeRepo.owner}/{activeRepo.name}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-1 font-mono">
                    <span>Pinned SHA: {activeRepo.selected_commit_sha || 'N/A'}</span>
                    <span>·</span>
                    <span>Branch: {activeRepo.selected_branch}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('analyzer')}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white whitespace-nowrap shrink-0"
                >
                  Open in Analyzer
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs font-medium text-slate-400" htmlFor="branch-select">
                  Branch:
                </label>
                <select
                  id="branch-select"
                  value={selectedBranch}
                  onChange={(e) => setSelectedBranch(e.target.value)}
                  className="rounded-lg bg-[#0B1020] border border-slate-700/80 px-3 py-1.5 text-sm font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                >
                  {branches.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={checkingOut || !selectedBranch}
                  onClick={() => handleCheckout(selectedBranch)}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 disabled:opacity-50 whitespace-nowrap"
                >
                  {checkingOut ? 'Checking out...' : 'Checkout Branch Head'}
                </button>
              </div>

              <div className="overflow-x-auto max-h-96 overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                      <th className="py-2 pr-3 font-medium">Commit</th>
                      <th className="py-2 px-3 font-medium">Message</th>
                      <th className="py-2 px-3 font-medium">Author</th>
                      <th className="py-2 pl-3 text-right font-medium">Pin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-xs">
                    {commits.map((c) => {
                      const isPinned = c.commit_sha === activeRepo.selected_commit_sha;
                      return (
                        <tr key={c.id} className={isPinned ? 'bg-indigo-500/10' : 'hover:bg-slate-800/30'}>
                          <td className="py-2.5 pr-3 font-mono text-indigo-300 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1">
                              <GitCommit className="h-3.5 w-3.5 text-slate-500" />
                              {c.short_sha}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-200 max-w-md truncate">{c.message}</td>
                          <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">{c.author_name}</td>
                          <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                            {isPinned ? (
                              <span className="text-emerald-400 font-medium">Pinned</span>
                            ) : (
                              <button
                                type="button"
                                disabled={checkingOut}
                                onClick={() => handleCheckout(selectedBranch || c.branch, c.commit_sha)}
                                className="text-indigo-400 hover:text-indigo-300 font-medium"
                              >
                                Select SHA
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
