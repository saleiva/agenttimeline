export const TASK_STATUSES = ['running', 'succeeded', 'failed', 'cancelled', 'unknown'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** The one shape the viewer renders. Loosely modelled on an OpenTelemetry span. */
export interface TimelineTask {
  id: string;
  /** Skill or task name: sets the lane and the bar colour. */
  name: string;
  /** Task type, e.g. 'skill'; shown in the hover card. */
  kind?: string;
  /** Drives the bar treatment. */
  status: TaskStatus;
  /** Why it failed or was cancelled, or 'orphaned'. */
  statusReason?: string;
  /** Epoch ms. */
  start: number;
  /** Epoch ms. Missing = still running. */
  end?: number;
  /** User or agent that ran it; shown on hover. */
  actor?: string;
  /** A task started by another task. */
  parentId?: string;
  /** Groups related tasks, e.g. one session. */
  traceId?: string;
  /** Shown on hover. */
  attributes: Record<string, unknown>;
  output?: unknown;
  error?: unknown;
}

/** A row of the native `tasks` table, as the postgres driver returns it. */
export interface TaskRow {
  id: string;
  name: string;
  kind: string;
  status: TaskStatus;
  status_reason: string | null;
  outcome_source: 'inferred' | 'explicit';
  started_at: Date;
  ended_at: Date | null;
  actor: string | null;
  session_id: string;
  parent_id: string | null;
  attributes: Record<string, unknown> | null;
  output: unknown;
  error: unknown;
  updated_at: Date;
}
