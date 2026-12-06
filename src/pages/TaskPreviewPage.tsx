import { useEffect, useState } from 'react';
import { Check, Edit3, FolderGit2, Save, X } from 'lucide-react';
import { api } from '../services/api';
import type { GeneratedTask, NavSection } from '../types/factory';
import { StatusText } from '../components/StatusText';

interface TaskPreviewPageProps {
  tasks: GeneratedTask[];
  selectedTaskId: string;
  onSelectTask: (taskId: string) => void;
  onRefresh: () => Promise<void>;
  onNavigate: (section: NavSection) => void;
  notify: (type: 'success' | 'error' | 'info' | 'warning', title: string, detail?: string) => void;
}

export function TaskPreviewPage({
  tasks,
  selectedTaskId,
  onSelectTask,
  onRefresh,
  onNavigate,
  notify,
}: TaskPreviewPageProps) {
  const activeTask = tasks.find((t) => t.id === selectedTaskId) || tasks[0] || null;
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [problemStatement, setProblemStatement] = useState('');
  const [expectedBehavior, setExpectedBehavior] = useState('');
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [requirementsText, setRequirementsText] = useState('');
  const [criteriaText, setCriteriaText] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!activeTask) return;
    setEditing(false);
    setTitle(activeTask.title);
    setProblemStatement(activeTask.problem_statement);
    setExpectedBehavior(activeTask.expected_behavior);
    setDifficulty(activeTask.difficulty);
    setRequirementsText(activeTask.requirements.join('\n'));
    setCriteriaText(activeTask.acceptance_criteria.join('\n'));
  }, [activeTask?.id]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTask) return;
    setSaving(true);
    try {
      await api.updateTask(activeTask.id, {
        title: title.trim(),
        problem_statement: problemStatement.trim(),
        expected_behavior: expectedBehavior.trim(),
        difficulty,
        requirements: requirementsText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        acceptance_criteria: criteriaText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      await onRefresh();
      setEditing(false);
      notify('success', 'Task specification updated');
    } catch (err: unknown) {
      notify('error', 'Failed to update task', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleApprove() {
    if (!activeTask) return;
    try {
      await api.approveTask(activeTask.id);
      await onRefresh();
      notify('success', 'Task approved', 'Ready for solution generation and Harbor packaging.');
    } catch (err: unknown) {
      notify('error', 'Approval failed', err instanceof Error ? err.message : String(err));
    }
  }

  async function handleReject() {
    if (!activeTask) return;
    try {
      await api.rejectTask(activeTask.id);
      await onRefresh();
      notify('warning', 'Task rejected');
    } catch (err: unknown) {
      notify('error', 'Rejection failed', err instanceof Error ? err.message : String(err));
    }
  }

  if (tasks.length === 0) {
    return (
      <div className="rounded-xl bg-[#11182B] border border-slate-800/90 p-10 text-center">
        <p className="text-sm text-slate-400">No tasks generated yet.</p>
        <button
          type="button"
          onClick={() => onNavigate('generator')}
          className="mt-4 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white"
        >
          Go to AI Task Generator
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Task Card Selector */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-200 px-1">Tasks ({tasks.length})</h3>
        <div className="space-y-2.5 max-h-[75vh] overflow-y-auto pr-1">
          {tasks.map((task) => {
            const isSelected = activeTask?.id === task.id;
            return (
              <button
                key={task.id}
                type="button"
                onClick={() => onSelectTask(task.id)}
                className={`w-full text-left rounded-xl p-4 border transition-colors ${
                  isSelected
                    ? 'bg-indigo-500/10 border-indigo-500/50'
                    : 'bg-[#11182B] border-slate-800/90 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-400 font-mono">
                  <span>{task.task_code}</span>
                  <StatusText status={task.status} />
                </div>
                <div className="mt-1.5 text-sm font-semibold text-slate-100 line-clamp-2">
                  {task.title}
                </div>
                <div className="mt-2 flex items-center gap-2 text-xs text-slate-400">
                  <span className="capitalize">{task.difficulty}</span>
                  <span>·</span>
                  <span className="font-mono">{task.commit_sha.slice(0, 7)}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Detailed Task Preview & Inline Edit */}
      <div className="lg:col-span-2 rounded-xl bg-[#11182B] border border-slate-800/90 p-6">
        {activeTask && !editing && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-800/80 pb-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-400">
                  <span>{activeTask.task_code}</span>
                  <span>·</span>
                  <span className="capitalize">{activeTask.difficulty}</span>
                  <span>·</span>
                  <span>{activeTask.estimated_complexity}</span>
                  <span>·</span>
                  <StatusText status={activeTask.status} />
                </div>
                <h2 className="text-xl font-semibold text-slate-100">{activeTask.title}</h2>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>Edit Task</span>
                </button>
                <button
                  type="button"
                  onClick={handleApprove}
                  disabled={activeTask.status === 'approved'}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Approve</span>
                </button>
                <button
                  type="button"
                  onClick={handleReject}
                  disabled={activeTask.status === 'rejected'}
                  className="px-3 py-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-500 disabled:opacity-40 text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Reject</span>
                </button>
              </div>
            </div>

            {/* Repository Provenance */}
            <div className="rounded-lg bg-[#0B1020] border border-slate-800/80 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs font-mono text-slate-300">
              <span>{activeTask.repo_url}</span>
              <span>
                {activeTask.branch_name} @ {activeTask.commit_sha}
              </span>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-400">Problem Description</h3>
              <p className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                {activeTask.problem_statement}
              </p>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-400">Requirements</h3>
              <ul className="list-disc pl-5 space-y-1 text-sm text-slate-200">
                {activeTask.requirements.map((req, i) => (
                  <li key={i}>{req}</li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-400">Source Code References</h3>
              <div className="space-y-1 font-mono text-xs text-indigo-300">
                {activeTask.relevant_files.map((f) => (
                  <div key={f}>{f}</div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-400">Expected Behavior</h3>
              <p className="text-sm text-slate-200 whitespace-pre-wrap">{activeTask.expected_behavior}</p>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-400">Acceptance Criteria</h3>
              <ul className="list-disc pl-5 space-y-1 text-sm text-slate-200">
                {activeTask.acceptance_criteria.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-400">
                Test Cases ({activeTask.test_cases.length})
              </h3>
              <div className="divide-y divide-slate-800/70 border border-slate-800/80 rounded-lg bg-[#0B1020]">
                {activeTask.test_cases.map((tc, i) => (
                  <div key={i} className="p-3.5 space-y-1">
                    <div className="font-mono text-xs font-medium text-blue-300">{tc.name}</div>
                    <p className="text-xs text-slate-300">{tc.description}</p>
                    <p className="text-xs text-slate-400">
                      Scenario: {tc.input_or_scenario} · Expected: {tc.expected_outcome}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-800/80 flex justify-end">
              <button
                type="button"
                onClick={() => onNavigate('solution')}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white inline-flex items-center gap-2 whitespace-nowrap"
              >
                <FolderGit2 className="h-4 w-4" />
                <span>Proceed to Solution Generator</span>
              </button>
            </div>
          </div>
        )}

        {activeTask && editing && (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
              <h3 className="text-base font-semibold text-slate-100">Edit Task Specification</h3>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="text-xs text-slate-400 hover:text-slate-200"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-400 mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-lg bg-[#0B1020] border border-slate-700 px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Difficulty</label>
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as 'easy' | 'medium' | 'hard')}
                  className="w-full rounded-lg bg-[#0B1020] border border-slate-700 px-3 py-2 text-sm text-slate-100"
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">Problem Statement</label>
              <textarea
                rows={4}
                required
                value={problemStatement}
                onChange={(e) => setProblemStatement(e.target.value)}
                className="w-full rounded-lg bg-[#0B1020] border border-slate-700 px-3 py-2 text-sm text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Requirements (one per line)
              </label>
              <textarea
                rows={4}
                value={requirementsText}
                onChange={(e) => setRequirementsText(e.target.value)}
                className="w-full rounded-lg bg-[#0B1020] border border-slate-700 px-3 py-2 text-sm text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">Expected Behavior</label>
              <textarea
                rows={3}
                value={expectedBehavior}
                onChange={(e) => setExpectedBehavior(e.target.value)}
                className="w-full rounded-lg bg-[#0B1020] border border-slate-700 px-3 py-2 text-sm text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Acceptance Criteria (one per line)
              </label>
              <textarea
                rows={3}
                value={criteriaText}
                onChange={(e) => setCriteriaText(e.target.value)}
                className="w-full rounded-lg bg-[#0B1020] border border-slate-700 px-3 py-2 text-sm text-slate-100"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white inline-flex items-center gap-1.5"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{saving ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
