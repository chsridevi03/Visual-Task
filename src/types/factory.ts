export type NavSection =
  | 'dashboard'
  | 'connect'
  | 'analyzer'
  | 'generator'
  | 'preview'
  | 'solution'
  | 'harbor'
  | 'docker'
  | 'tasks'
  | 'settings';

export interface Repository {
  id: string;
  url: string;
  owner: string;
  name: string;
  default_branch: string;
  selected_branch: string;
  selected_commit_sha: string;
  local_path: string;
  status: 'cloning' | 'ready' | 'error';
  error_message?: string | null;
  description: string;
  stars: number;
  primary_language: string;
  created_at: string;
  updated_at: string;
}

export interface RepositoryCommit {
  id: string;
  repository_id: string;
  branch: string;
  commit_sha: string;
  short_sha: string;
  author_name: string;
  author_email: string;
  message: string;
  committed_at: string;
}

export interface AnalysisResult {
  id: string;
  repository_id: string;
  commit_sha: string;
  languages: Array<{ name: string; files: number; lines: number; percentage: number }>;
  structure: { totalFiles: number; sampleTree: string[] };
  important_files: string[];
  symbols: Array<{
    path: string;
    classes: Array<{ name: string; line: number; methods: string[]; doc?: string }>;
    functions: Array<{ name: string; line: number; args: string[]; doc?: string }>;
  }>;
  tests: string[];
  dependencies: Array<{ name: string; source: string; version?: string }>;
  build_commands: string[];
  test_commands: string[];
  areas: Array<{ name: string; fileCount: number }>;
  opportunities: Array<{
    title: string;
    area: string;
    rationale: string;
    targetFiles: string[];
  }>;
  readme_excerpt: string;
  created_at: string;
}

export interface TaskTestCase {
  name: string;
  description: string;
  input_or_scenario: string;
  expected_outcome: string;
}

export interface GeneratedTask {
  id: string;
  repository_id: string;
  task_code: string;
  title: string;
  problem_statement: string;
  requirements: string[];
  relevant_files: string[];
  expected_behavior: string;
  acceptance_criteria: string[];
  test_cases: TaskTestCase[];
  difficulty: 'easy' | 'medium' | 'hard';
  estimated_complexity: string;
  repo_url: string;
  branch_name: string;
  commit_sha: string;
  area: string;
  status: 'draft' | 'approved' | 'rejected';
  evidence_verified: boolean;
  artifact_path: string;
  created_at: string;
  updated_at: string;
  latest_solution?: {
    id: string;
    status: string;
    tests_executed: number;
    tests_passed: number;
    created_at: string;
  } | null;
  latest_package?: {
    id: string;
    status: string;
    schema_valid: number;
    cli_validated: number;
    created_at: string;
  } | null;
  latest_docker_validation?: {
    id: string;
    build_status: string;
    test_status: string;
    exit_code: number | null;
    execution_time_ms: number;
    created_at: string;
  } | null;
}

export interface ReferenceSolution {
  id: string;
  task_id: string;
  branch_name: string;
  patch_content: string;
  patch_path: string;
  modified_files: string[];
  test_command: string;
  test_output: string;
  test_exit_code: number | null;
  tests_executed: boolean;
  tests_passed: boolean;
  criteria_evaluation: Array<{ criterion: string; addressed: boolean; notes: string }>;
  status: string;
  error_message?: string | null;
  created_at: string;
}

export interface HarborPackage {
  id: string;
  task_id: string;
  package_dir: string;
  harbor_version_detected: string | null;
  cli_available: boolean;
  schema_valid: boolean;
  cli_validated: boolean;
  validation_output: string;
  files: string[];
  task_toml_content: string;
  instruction_md_content: string;
  status: string;
  created_at: string;
}

export interface DockerValidationResult {
  id: string;
  task_id: string;
  package_id: string | null;
  image_tag: string;
  build_status: string;
  container_status: string;
  test_status: string;
  exit_code: number | null;
  execution_time_ms: number;
  logs: string;
  log_path: string;
  error_message?: string | null;
  created_at: string;
}

export interface ActivityLog {
  id: string;
  category: string;
  entity_id: string;
  level: 'info' | 'success' | 'warning' | 'error';
  message: string;
  detail: string;
  created_at: string;
}

export interface DashboardStats {
  totalRepositories: number;
  readyRepositories: number;
  totalTasksGenerated: number;
  approvedTasks: number;
  totalHarborPackages: number;
  successfulValidations: number;
  failedValidations: number;
  unavailableValidations: number;
  tasksByDifficulty: Array<{ difficulty: string; count: number }>;
  tasksByStatus: Array<{ status: string; count: number }>;
  recentActivity: ActivityLog[];
  repositories: Repository[];
}

export interface ToolCapability {
  available: boolean;
  version: string | null;
  detail: string;
}

export interface SystemCapabilities {
  gemini: ToolCapability;
  git: ToolCapability;
  python: ToolCapability;
  docker: ToolCapability;
  harbor: ToolCapability;
  githubTokenConfigured: boolean;
  artifactsDir: string;
  databasePath: string;
}

export interface PipelineProgressEvent {
  type:
    | 'connected'
    | 'repo_clone'
    | 'repo_analyze'
    | 'task_generate'
    | 'solution_generate'
    | 'harbor_package'
    | 'docker_validate'
    | 'activity';
  entityId?: string;
  stage?: string;
  progress?: number;
  status?: 'running' | 'completed' | 'error' | 'warning';
  message?: string;
  detail?: string;
  timestamp: string;
}
