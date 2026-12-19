import { z } from 'zod';
import { TASK_STATUSES, type TaskRow, type TimelineTask } from './types';

export const taskStatusSchema = z.enum(TASK_STATUSES);

export const timelineTaskSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: z.string().optional(),
  status: taskStatusSchema,
  statusReason: z.string().optional(),
  start: z.number().finite(),
  end: z.number().finite().optional(),
  actor: z.string().optional(),
  parentId: z.string().optional(),
  traceId: z.string().optional(),
  attributes: z.record(z.string(), z.unknown()),
  output: z.unknown().optional(),
  error: z.unknown().optional(),
});

export const tasksResponseSchema = z.object({
  tasks: z.array(timelineTaskSchema),
  /** Server clock (epoch ms) at query time; pass it back as `since`. */
  serverTime: z.number(),
});
export type TasksResponse = z.infer<typeof tasksResponseSchema>;

/** Time can come as epoch ms or an ISO string. */
const time = z.union([z.coerce.number().finite(), z.iso.datetime({ offset: true }).transform((s) => Date.parse(s))]);

export const tasksQuerySchema = z.object({
  from: time.optional(),
  to: time.optional(),
  since: time.optional(),
});

/** Strings a hook could not fill in ("", "${x}", "null") count as missing. */
const hookString = z
  .unknown()
  .transform((v) => {
    if (v == null) return undefined;
    const s = typeof v === 'string' ? v : JSON.stringify(v);
    const t = s.trim();
    if (!t || t === 'null' || t === 'undefined' || /^\$\{[^}]*\}$/.test(t)) return undefined;
    return t.slice(0, 4000);
  })
  .optional();

/**
 * One hook event, as the reporter plugin's mcp_tool hooks send it.
 * Only these fields are kept; everything else in the body is dropped.
 */
export const hookEventSchema = z.object({
  event: hookString,
  hook_event_name: hookString,
  session_id: hookString,
  prompt_id: hookString,
  tool_use_id: hookString,
  tool_name: hookString,
  skill: hookString,
  command_name: hookString,
  expansion_type: hookString,
  agent_id: hookString,
  agent_type: hookString,
  error: hookString,
  error_details: hookString,
  is_interrupt: hookString,
  last_assistant_message: hookString,
  reason: hookString,
  cwd: hookString,
  model: hookString,
  actor: hookString,
  surface: hookString,
  timestamp: hookString,
});
export type HookEvent = z.output<typeof hookEventSchema>;

export const taskOutcomeSchema = z.object({
  status: z.enum(['succeeded', 'failed', 'cancelled']),
  summary: z.string().max(4000).optional(),
  result: z.unknown().optional(),
  skill: z.string().max(200).optional(),
  session_id: z.string().max(200).optional(),
  task_id: z.string().max(400).optional(),
});
export type TaskOutcome = z.infer<typeof taskOutcomeSchema>;

const ms = (d: Date | null) => (d ? d.getTime() : undefined);
const opt = <T>(v: T | null) => (v == null ? undefined : v);

/** The native table maps onto TimelineTask one to one. */
export function rowToTask(r: TaskRow): TimelineTask {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    status: r.status,
    statusReason: opt(r.status_reason),
    start: r.started_at.getTime(),
    end: ms(r.ended_at),
    actor: opt(r.actor),
    parentId: opt(r.parent_id),
    traceId: r.session_id,
    attributes: r.attributes ?? {},
    output: opt(r.output),
    error: opt(r.error),
  };
}
