import type { Response } from 'express';
import { logActivity } from './database.ts';

export interface PipelineProgressEvent {
  type:
    | 'repo_clone'
    | 'repo_analyze'
    | 'task_generate'
    | 'solution_generate'
    | 'harbor_package'
    | 'docker_validate'
    | 'activity';
  entityId?: string;
  stage: string;
  progress: number; // 0 to 100
  status: 'running' | 'completed' | 'error' | 'warning';
  message: string;
  detail?: string;
  timestamp: string;
}

const clients = new Set<Response>();

export function subscribeSse(res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  clients.add(res);
  res.write(`data: ${JSON.stringify({ type: 'connected', timestamp: new Date().toISOString() })}\n\n`);

  const keepAlive = setInterval(() => {
    try {
      res.write(`: heartbeat\n\n`);
    } catch {
      clearInterval(keepAlive);
      clients.delete(res);
    }
  }, 20000);

  res.on('close', () => {
    clearInterval(keepAlive);
    clients.delete(res);
  });
}

export function broadcastEvent(event: Omit<PipelineProgressEvent, 'timestamp'>, persistLog = true): void {
  const payload: PipelineProgressEvent = {
    ...event,
    timestamp: new Date().toISOString(),
  };

  if (persistLog) {
    const level =
      event.status === 'error'
        ? 'error'
        : event.status === 'completed'
        ? 'success'
        : event.status === 'warning'
        ? 'warning'
        : 'info';
    logActivity(event.type, event.message, {
      entityId: event.entityId,
      level,
      detail: event.detail || '',
    });
  }

  const serialized = `data: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    try {
      client.write(serialized);
    } catch {
      clients.delete(client);
    }
  }
}
