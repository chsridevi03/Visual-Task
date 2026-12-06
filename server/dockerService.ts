import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { LOGS_DIR, resolveInside } from './config.ts';
import { getDb, newId, nowIso } from './database.ts';
import { broadcastEvent } from './events.ts';
import { buildHarborPackage } from './harborService.ts';

const execFileAsync = promisify(execFile);

export async function runDockerValidation(taskId: string) {
  const db = getDb();
  const task = db.prepare(`SELECT * FROM generated_tasks WHERE id = ?`).get(taskId) as
    | Record<string, string>
    | undefined;
  if (!task) {
    throw new Error('Task not found.');
  }

  let pkg = db.prepare(`SELECT * FROM harbor_packages WHERE task_id = ?`).get(taskId) as
    | { id: string; package_dir: string }
    | undefined;
  if (!pkg || !fs.existsSync(pkg.package_dir)) {
    const built = await buildHarborPackage(taskId);
    pkg = { id: built.id, package_dir: built.package_dir };
  }

  const imageTag = `vtf-task-${task.task_code.toLowerCase().replace(/[^a-z0-9_.-]/g, '-')}`;
  const logPath = resolveInside(LOGS_DIR, `${task.task_code}-${Date.now()}.log`);
  const startTime = Date.now();

  broadcastEvent({
    type: 'docker_validate',
    entityId: taskId,
    stage: 'checking_engine',
    progress: 10,
    status: 'running',
    message: `Checking Docker Engine availability for ${task.task_code}`,
  });

  // Check real Docker Engine availability
  try {
    await execFileAsync('docker', ['info', '--format', '{{.ServerVersion}}'], { timeout: 5000 });
  } catch (err: unknown) {
    const e = err as { code?: string; stderr?: string; message?: string };
    const reason =
      e.code === 'ENOENT'
        ? 'Docker CLI is not installed in the current container environment.'
        : `Docker daemon is unavailable: ${(e.stderr || e.message || '').trim()}`;

    const diagnosticLog = [
      `[${nowIso()}] Docker Validation Diagnostic for ${task.task_code}`,
      `Package Directory: ${pkg.package_dir}`,
      `Status: UNAVAILABLE`,
      `Reason: ${reason}`,
      '',
      'To execute real containerized validation locally:',
      `  1. Ensure Docker Engine is running on your machine`,
      `  2. docker build -t ${imageTag} ${pkg.package_dir}/environment`,
      `  3. docker run --rm --network=none --cap-drop=ALL --memory=1024m --cpus=1 -v ${pkg.package_dir}/tests:/tests:ro ${imageTag} /tests/test.sh`,
    ].join('\n');

    fs.writeFileSync(logPath, diagnosticLog, 'utf-8');

    const validationId = newId('dvr');
    const createdAt = nowIso();
    db.prepare(
      `INSERT INTO docker_validation_results (
        id, task_id, package_id, image_tag, build_status, container_status, test_status,
        exit_code, execution_time_ms, logs, log_path, error_message, created_at
      ) VALUES (?, ?, ?, ?, 'unavailable', 'unavailable', 'unavailable', NULL, ?, ?, ?, ?, ?)`
    ).run(
      validationId,
      taskId,
      pkg.id,
      imageTag,
      Date.now() - startTime,
      diagnosticLog,
      logPath,
      reason,
      createdAt
    );

    broadcastEvent({
      type: 'docker_validate',
      entityId: taskId,
      stage: 'unavailable',
      progress: 0,
      status: 'error',
      message: `Docker Engine unavailable for ${task.task_code}`,
      detail: reason,
    });

    return {
      id: validationId,
      task_id: taskId,
      package_id: pkg.id,
      image_tag: imageTag,
      build_status: 'unavailable',
      container_status: 'unavailable',
      test_status: 'unavailable',
      exit_code: null,
      execution_time_ms: Date.now() - startTime,
      logs: diagnosticLog,
      log_path: logPath,
      error_message: reason,
      created_at: createdAt,
    };
  }

  // Real Docker Build + Run + Cleanup
  const logs: string[] = [];
  const containerName = `vtf-run-${task.task_code.replace(/[^a-z0-9_-]/g, '')}-${Date.now()}`;
  const verifierLogsDir = path.join(LOGS_DIR, `verifier-${Date.now()}`);
  fs.mkdirSync(verifierLogsDir, { recursive: true });

  let buildStatus = 'failed';
  let containerStatus = 'not_started';
  let testStatus = 'not_run';
  let exitCode: number | null = null;
  let errorMessage: string | null = null;

  try {
    broadcastEvent(
      {
        type: 'docker_validate',
        entityId: taskId,
        stage: 'building',
        progress: 35,
        status: 'running',
        message: `Building Docker image ${imageTag}`,
      },
      false
    );

    const buildRes = await execFileAsync(
      'docker',
      ['build', '-t', imageTag, path.join(pkg.package_dir, 'environment')],
      { timeout: 300000, maxBuffer: 10 * 1024 * 1024 }
    );
    logs.push('=== DOCKER BUILD ===', buildRes.stdout, buildRes.stderr);
    buildStatus = 'passed';

    broadcastEvent(
      {
        type: 'docker_validate',
        entityId: taskId,
        stage: 'running_tests',
        progress: 70,
        status: 'running',
        message: `Running isolated container validation for ${task.task_code}`,
      },
      false
    );

    const hasPatch = fs.existsSync(path.join(pkg.package_dir, 'solution', 'solution.patch'));
    const containerCmd = hasPatch
      ? '/solution/solve.sh && /tests/test.sh'
      : '/tests/test.sh';

    const runArgs = [
      'run',
      '--rm',
      '--name',
      containerName,
      '--network=none',
      '--cap-drop=ALL',
      '--security-opt=no-new-privileges',
      '--memory=1024m',
      '--cpus=1',
      '--pids-limit=256',
      '-v',
      `${path.join(pkg.package_dir, 'tests')}:/tests:ro`,
      '-v',
      `${path.join(pkg.package_dir, 'solution')}:/solution:ro`,
      '-v',
      `${verifierLogsDir}:/logs/verifier`,
      imageTag,
      'bash',
      '-c',
      containerCmd,
    ];

    containerStatus = 'running';
    try {
      const runRes = await execFileAsync('docker', runArgs, {
        timeout: 180000,
        maxBuffer: 10 * 1024 * 1024,
      });
      logs.push('=== DOCKER RUN ===', runRes.stdout, runRes.stderr);
      containerStatus = 'completed';
      testStatus = 'passed';
      exitCode = 0;
    } catch (runErr: unknown) {
      const e = runErr as { code?: number; stdout?: string; stderr?: string; message?: string };
      logs.push('=== DOCKER RUN (FAILED) ===', e.stdout || '', e.stderr || '', e.message || '');
      containerStatus = 'exited';
      testStatus = 'failed';
      exitCode = typeof e.code === 'number' ? e.code : 1;
      errorMessage = `Validation tests exited with code ${exitCode}`;
    }
  } catch (buildErr: unknown) {
    const e = buildErr as { code?: number; stdout?: string; stderr?: string; message?: string };
    logs.push('=== DOCKER BUILD FAILED ===', e.stdout || '', e.stderr || '', e.message || '');
    buildStatus = 'failed';
    containerStatus = 'not_started';
    testStatus = 'failed';
    exitCode = typeof e.code === 'number' ? e.code : 1;
    errorMessage = e.message || 'Docker build failed';
  } finally {
    // Cleanup temporary image & container
    try {
      await execFileAsync('docker', ['rm', '-f', containerName], { timeout: 10000 });
    } catch {
      // ignore if already removed
    }
    try {
      await execFileAsync('docker', ['rmi', '-f', imageTag], { timeout: 15000 });
    } catch {
      // ignore
    }
    try {
      fs.rmSync(verifierLogsDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }

  const executionTimeMs = Date.now() - startTime;
  const fullLog = logs.filter(Boolean).join('\n');
  fs.writeFileSync(logPath, fullLog, 'utf-8');

  const validationId = newId('dvr');
  const createdAt = nowIso();
  db.prepare(
    `INSERT INTO docker_validation_results (
      id, task_id, package_id, image_tag, build_status, container_status, test_status,
      exit_code, execution_time_ms, logs, log_path, error_message, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    validationId,
    taskId,
    pkg.id,
    imageTag,
    buildStatus,
    containerStatus,
    testStatus,
    exitCode,
    executionTimeMs,
    fullLog,
    logPath,
    errorMessage,
    createdAt
  );

  broadcastEvent({
    type: 'docker_validate',
    entityId: taskId,
    stage: 'completed',
    progress: 100,
    status: testStatus === 'passed' ? 'completed' : 'error',
    message:
      testStatus === 'passed'
        ? `Docker validation passed for ${task.task_code} (${executionTimeMs}ms)`
        : `Docker validation failed for ${task.task_code}`,
    detail: errorMessage || undefined,
  });

  return {
    id: validationId,
    task_id: taskId,
    package_id: pkg.id,
    image_tag: imageTag,
    build_status: buildStatus,
    container_status: containerStatus,
    test_status: testStatus,
    exit_code: exitCode,
    execution_time_ms: executionTimeMs,
    logs: fullLog,
    log_path: logPath,
    error_message: errorMessage,
    created_at: createdAt,
  };
}
