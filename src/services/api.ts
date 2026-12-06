import type {
  ActivityLog,
  AnalysisResult,
  DashboardStats,
  DockerValidationResult,
  GeneratedTask,
  HarborPackage,
  ReferenceSolution,
  Repository,
  RepositoryCommit,
  SystemCapabilities,
} from '../types/factory';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getCapabilities: () => request<SystemCapabilities>('/api/system/capabilities'),
  getDashboard: () => request<DashboardStats>('/api/dashboard'),
  getActivity: () => request<{ activity: ActivityLog[] }>('/api/activity'),

  getRepositories: () => request<{ repositories: Repository[] }>('/api/repositories'),
  connectRepository: (url: string) =>
    request<{ repository: Repository; branches: string[]; commits: RepositoryCommit[] }>(
      '/api/repositories/connect',
      { method: 'POST', body: JSON.stringify({ url }) }
    ),
  checkoutRef: (repoId: string, branch: string, commitSha?: string) =>
    request<{ repository: Repository; branches: string[]; commits: RepositoryCommit[] }>(
      `/api/repositories/${repoId}/checkout`,
      { method: 'POST', body: JSON.stringify({ branch, commit_sha: commitSha || undefined }) }
    ),
  getCommits: (repoId: string) =>
    request<{ commits: RepositoryCommit[] }>(`/api/repositories/${repoId}/commits`),
  deleteRepository: (repoId: string) =>
    request<{ deleted: boolean }>(`/api/repositories/${repoId}`, { method: 'DELETE' }),

  analyzeRepository: (repoId: string) =>
    request<{ analysis: AnalysisResult }>(`/api/repositories/${repoId}/analyze`, {
      method: 'POST',
    }),
  getAnalysis: (repoId: string) =>
    request<{ analysis: AnalysisResult | null }>(`/api/repositories/${repoId}/analysis`),

  generateTasks: (payload: {
    repository_id: string;
    count: number;
    difficulty: 'easy' | 'medium' | 'hard';
    area: string;
  }) => request<{ tasks: GeneratedTask[] }>('/api/tasks/generate', { method: 'POST', body: JSON.stringify(payload) }),
  regenerateTask: (taskId: string) =>
    request<{ task: GeneratedTask }>(`/api/tasks/${taskId}/regenerate`, { method: 'POST' }),
  getTasks: (params?: { q?: string; difficulty?: string; status?: string }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.difficulty) sp.set('difficulty', params.difficulty);
    if (params?.status) sp.set('status', params.status);
    const qs = sp.toString();
    return request<{ tasks: GeneratedTask[] }>(`/api/tasks${qs ? `?${qs}` : ''}`);
  },
  getTaskDetail: (taskId: string) =>
    request<{
      task: GeneratedTask;
      solution: ReferenceSolution | null;
      harbor_package: HarborPackage | null;
      docker_validations: DockerValidationResult[];
    }>(`/api/tasks/${taskId}`),
  updateTask: (
    taskId: string,
    payload: Partial<
      Pick<
        GeneratedTask,
        'title' | 'problem_statement' | 'expected_behavior' | 'difficulty' | 'requirements' | 'acceptance_criteria'
      >
    >
  ) => request<{ task: GeneratedTask }>(`/api/tasks/${taskId}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  approveTask: (taskId: string) =>
    request<{ task: GeneratedTask }>(`/api/tasks/${taskId}/approve`, { method: 'POST' }),
  rejectTask: (taskId: string) =>
    request<{ task: GeneratedTask }>(`/api/tasks/${taskId}/reject`, { method: 'POST' }),
  deleteTask: (taskId: string) =>
    request<{ deleted: boolean }>(`/api/tasks/${taskId}`, { method: 'DELETE' }),

  generateSolution: (taskId: string) =>
    request<{ solution: ReferenceSolution }>(`/api/tasks/${taskId}/solution`, { method: 'POST' }),
  getSolution: (taskId: string) =>
    request<{ solution: ReferenceSolution | null }>(`/api/tasks/${taskId}/solution`),

  buildHarborPackage: (taskId: string) =>
    request<{ harbor_package: HarborPackage }>(`/api/tasks/${taskId}/harbor`, { method: 'POST' }),
  getHarborPackage: (taskId: string) =>
    request<{ harbor_package: HarborPackage | null }>(`/api/tasks/${taskId}/harbor`),

  runDockerValidation: (taskId: string) =>
    request<{ validation: DockerValidationResult }>(`/api/tasks/${taskId}/docker-validate`, {
      method: 'POST',
    }),
  getDockerValidations: (taskId: string) =>
    request<{ validations: DockerValidationResult[] }>(`/api/tasks/${taskId}/docker-validations`),

  getSinglePackageDownloadUrl: (taskId: string) => `/api/packages/${taskId}/download`,
  getApprovedCollectionDownloadUrl: () => '/api/packages/export-approved',
};
