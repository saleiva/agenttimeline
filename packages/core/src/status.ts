import { TASK_STATUSES, type TaskStatus } from './types';

const ALIASES: Record<string, TaskStatus> = {
  completed: 'succeeded',
  complete: 'succeeded',
  success: 'succeeded',
  done: 'succeeded',
  ok: 'succeeded',
  error: 'failed',
  errored: 'failed',
  failure: 'failed',
  canceled: 'cancelled',
  aborted: 'cancelled',
  interrupted: 'cancelled',
  in_progress: 'running',
  started: 'running',
  pending: 'running',
};

/** Maps any status word onto TaskStatus; unknown values fall back to 'unknown'. */
export function normalizeStatus(value: unknown): TaskStatus {
  if (typeof value !== 'string') return 'unknown';
  const v = value.trim().toLowerCase();
  if ((TASK_STATUSES as readonly string[]).includes(v)) return v as TaskStatus;
  return ALIASES[v] ?? 'unknown';
}

export const isTerminal = (s: TaskStatus) => s !== 'running';
