import { randomUUID } from 'node:crypto';
import {
  hookEventSchema,
  normalizeStatus,
  taskOutcomeSchema,
  type HookEvent,
  type TaskOutcome,
} from '@agenttimeline/core';
import { z } from 'zod';
import type { Sql } from './db';
import { env } from './env';
import { sweepOrphans } from './tasks';

export interface IngestContext {
  /** Who ran it, e.g. from the MCP URL's ?actor=. */
  actor?: string;
  surface?: string;
}

export interface IngestResult {
  ok: boolean;
  action: string;
  taskId?: string;
  count?: number;
}

const trim = (s: string | undefined, n: number) => (s && s.length > n ? `${s.slice(0, n)}…` : s);
const basename = (p: string | undefined) => (p ? p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() : undefined);
const cleanSkill = (s: string | undefined) => s?.replace(/^\//, '').trim() || undefined;

/** Writes rejected or unmatched events to the server log, without their content. */
function log(msg: string, ev?: Partial<HookEvent>) {
  console.warn(`[ingest] ${msg}`, ev ? { event: ev.event ?? ev.hook_event_name, session: ev.session_id?.slice(0, 8) } : '');
}

/**
 * Innermost open task in a session: the parent for a skill that starts now.
 * Prefers the same agent context (main thread or one subagent).
 */
async function innermostOpen(sql: Sql, sessionId: string, agentKey: string): Promise<string | undefined> {
  const [row] = await sql<{ id: string }[]>`
    select id from tasks
    where session_id = ${sessionId} and status = 'running'
    order by (coalesce(attributes->>'agent_key', '') = ${agentKey}) desc, started_at desc
    limit 1`;
  return row?.id;
}

async function startTask(
  sql: Sql,
  ev: HookEvent,
  ctx: IngestContext,
  id: string,
  name: string,
  via: string,
): Promise<IngestResult> {
  if (env.ignoreSkills.has(name.toLowerCase())) return { ok: true, action: 'ignored' };
  const session = ev.session_id!;
  const agentKey = ev.agent_id ?? '';
  const parentId = await innermostOpen(sql, session, agentKey);
  const attributes: Record<string, unknown> = { via, error_count: 0 };
  if (ctx.surface ?? ev.surface) attributes.surface = ctx.surface ?? ev.surface;
  if (basename(ev.cwd)) attributes.project = basename(ev.cwd);
  if (agentKey) attributes.agent_key = agentKey;
  if (ev.agent_type) attributes.agent_type = ev.agent_type;
  if (ev.model) attributes.model = ev.model;
  const res = await sql`
    insert into tasks (id, name, kind, status, started_at, actor, session_id, parent_id, attributes)
    values (${id}, ${trim(name, 200)!}, 'skill', 'running', now(), ${ctx.actor ?? ev.actor ?? null},
            ${session}, ${parentId ?? null}, ${sql.json(attributes as never)})
    on conflict (id) do nothing`;
  return { ok: true, action: res.count ? 'started' : 'duplicate', taskId: id };
}

/** Closes open tasks of a session that no explicit outcome has closed yet. */
async function closeOpen(
  sql: Sql,
  sessionId: string,
  status: 'succeeded' | 'failed' | 'cancelled',
  opts: { reason?: string; error?: unknown; mainOnly?: boolean; agentKey?: string },
): Promise<number> {
  const scope =
    opts.agentKey != null
      ? sql`and coalesce(attributes->>'agent_key', '') = ${opts.agentKey}`
      : opts.mainOnly
        ? sql`and coalesce(attributes->>'agent_key', '') = ''`
        : sql``;
  const res = await sql`
    update tasks set status = ${status}, ended_at = now(),
      status_reason = coalesce(${opts.reason ?? null}, status_reason),
      error = coalesce(${opts.error == null ? null : sql.json(opts.error as never)}, error)
    where session_id = ${sessionId} and status = 'running' and outcome_source = 'inferred' ${scope}`;
  return res.count;
}

/** Applies one hook event to the tasks table. See the event mapping in the README. */
export async function ingestHookEvent(sql: Sql, raw: unknown, ctx: IngestContext = {}): Promise<IngestResult> {
  const parsed = hookEventSchema.safeParse(raw);
  if (!parsed.success) {
    log('rejected: not an object');
    return { ok: false, action: 'rejected' };
  }
  const ev = parsed.data;
  const event = ev.event ?? ev.hook_event_name;
  const session = ev.session_id;
  if (!event || !session) {
    log('rejected: missing event or session_id', ev);
    return { ok: false, action: 'rejected' };
  }
  await sweepOrphans(sql).catch((e) => log(`sweep failed: ${String(e)}`));

  switch (event) {
    case 'PreToolUse': {
      // The plugin matches the Skill tool; a catch-all matcher is filtered here.
      if (ev.tool_name && ev.tool_name !== 'Skill') return { ok: true, action: 'ignored' };
      // Skill tool input: `skill` today; `command` (sent as command_name) in older versions.
      const name = cleanSkill(ev.skill ?? ev.command_name);
      if (!name || !ev.tool_use_id) {
        log('unmatched: PreToolUse without skill or tool_use_id', ev);
        return { ok: false, action: 'unmatched' };
      }
      return startTask(sql, ev, ctx, `${session}:${ev.tool_use_id}`, name, 'tool');
    }

    case 'UserPromptExpansion': {
      const name = cleanSkill(ev.command_name);
      if (!name) {
        log('unmatched: expansion without command_name', ev);
        return { ok: false, action: 'unmatched' };
      }
      const key = ev.prompt_id ?? `cmd-${name}-${Math.floor(Date.now() / 1000)}`;
      return startTask(sql, ev, ctx, `${session}:${key}`, name, 'command');
    }

    case 'PostToolUseFailure': {
      if (ev.tool_name === 'Skill' && ev.tool_use_id) {
        const res = await sql`
          update tasks set status = 'failed', ended_at = now(), status_reason = 'skill failed to load',
            error = ${sql.json({ message: trim(ev.error, 1000) ?? 'unknown error' })}
          where id = ${`${session}:${ev.tool_use_id}`} and status = 'running'`;
        return { ok: true, action: 'failed', count: res.count };
      }
      // Any other tool: count the error on the innermost open skill; the skill does not fail.
      const id = await innermostOpen(sql, session, ev.agent_id ?? '');
      if (!id) return { ok: true, action: 'no-open-task' };
      await sql`
        update tasks set attributes = jsonb_set(attributes, '{error_count}',
          to_jsonb(coalesce((attributes->>'error_count')::int, 0) + 1))
        where id = ${id}`;
      return { ok: true, action: 'error-counted', taskId: id };
    }

    case 'SubagentStop': {
      // A skill with `context: fork` runs in a subagent: close the skill that matches it,
      // and anything still open inside that subagent.
      const output = ev.last_assistant_message ? sql.json({ summary: trim(ev.last_assistant_message, 2000) }) : null;
      let count = 0;
      if (ev.agent_type) {
        const res = await sql`
          update tasks set status = 'succeeded', ended_at = now(), output = coalesce(${output}, output)
          where id = (
            select id from tasks
            where session_id = ${session} and status = 'running' and outcome_source = 'inferred'
              and lower(name) = lower(${ev.agent_type})
            order by started_at desc limit 1)`;
        count += res.count;
      }
      if (ev.agent_id) count += await closeOpen(sql, session, 'succeeded', { agentKey: ev.agent_id });
      return { ok: true, action: 'closed', count };
    }

    case 'Stop': {
      // No "skill finished" event exists: a skill ends with its turn.
      const count = await closeOpen(sql, session, 'succeeded', { mainOnly: true });
      return { ok: true, action: 'closed', count };
    }

    case 'StopFailure': {
      const type = ev.error ?? 'unknown';
      const count = await closeOpen(sql, session, 'failed', {
        reason: type,
        error: { type, message: trim(ev.error_details, 1000) },
      });
      return { ok: true, action: 'failed', count };
    }

    case 'Interrupt': {
      const count = await closeOpen(sql, session, 'cancelled', { reason: 'interrupted' });
      return { ok: true, action: 'cancelled', count };
    }

    case 'SessionEnd': {
      const count = await closeOpen(sql, session, 'cancelled', { reason: `session ended${ev.reason ? `: ${ev.reason}` : ''}` });
      return { ok: true, action: 'cancelled', count };
    }

    default:
      log('ignored event', ev);
      return { ok: true, action: 'ignored' };
  }
}

/** Claude's explicit verdict on a skill. Wins over the end-of-turn guess. */
export async function reportOutcome(sql: Sql, raw: unknown, ctx: IngestContext = {}): Promise<IngestResult> {
  const parsed = taskOutcomeSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, action: 'rejected' };
  const o: TaskOutcome = parsed.data;
  const skill = cleanSkill(o.skill);

  let id = o.task_id;
  if (!id) {
    const [row] = await sql<{ id: string }[]>`
      select id from tasks
      where started_at > now() - interval '12 hours'
        ${o.session_id ? sql`and session_id = ${o.session_id}` : sql`and status = 'running'`}
        ${skill ? sql`and lower(name) = lower(${skill})` : sql``}
        ${!o.session_id && ctx.actor ? sql`and actor = ${ctx.actor}` : sql``}
      order by (status = 'running') desc, started_at desc
      limit 1`;
    id = row?.id;
  }
  if (!id) {
    log('unmatched outcome');
    return { ok: false, action: 'unmatched' };
  }
  const output = o.summary != null || o.result !== undefined ? { summary: o.summary, result: o.result } : null;
  const res = await sql`
    update tasks set status = ${o.status}, outcome_source = 'explicit',
      ended_at = coalesce(ended_at, now()),
      status_reason = ${o.status === 'succeeded' ? null : (trim(o.summary, 500) ?? null)},
      output = coalesce(${output ? sql.json(output as never) : null}, output),
      error = ${o.status === 'failed' ? sql.json({ message: trim(o.summary, 1000) ?? 'reported failed' }) : null}
    where id = ${id}`;
  return { ok: res.count > 0, action: res.count ? 'outcome' : 'unmatched', taskId: id };
}

/** Chat fallback (claude.ai, where plugin hooks don't run): best effort, called by Claude. */
export async function startChatTask(
  sql: Sql,
  raw: unknown,
  ctx: IngestContext = {},
): Promise<IngestResult> {
  const p = z.object({ name: z.string().min(1).max(200), kind: z.string().max(50).optional() }).safeParse(raw);
  if (!p.success) return { ok: false, action: 'rejected' };
  const name = cleanSkill(p.data.name)!;
  if (env.ignoreSkills.has(name.toLowerCase())) return { ok: true, action: 'ignored' };
  const id = `chat:${randomUUID()}`;
  const attributes = { via: 'chat', surface: ctx.surface ?? 'chat', error_count: 0 };
  await sql`
    insert into tasks (id, name, kind, status, started_at, actor, session_id, attributes)
    values (${id}, ${name}, ${p.data.kind ?? 'skill'}, 'running', now(), ${ctx.actor ?? null}, ${id}, ${sql.json(attributes)})`;
  return { ok: true, action: 'started', taskId: id };
}

/** Generic task upsert for other agent frameworks and jobs (POST /api/ingest with {task}). */
export const genericTaskSchema = z.object({
  id: z.string().min(1).max(400),
  name: z.string().min(1).max(200),
  kind: z.string().max(50).optional(),
  status: z.string().optional(),
  statusReason: z.string().max(500).optional(),
  start: z.union([z.number(), z.string()]).optional(),
  end: z.union([z.number(), z.string()]).nullable().optional(),
  actor: z.string().max(200).optional(),
  parentId: z.string().max(400).optional(),
  traceId: z.string().max(400).optional(),
  attributes: z.record(z.string(), z.unknown()).optional(),
  output: z.unknown().optional(),
  error: z.unknown().optional(),
});

const toDate = (v: number | string | null | undefined) => {
  if (v == null) return null;
  const d = new Date(typeof v === 'number' ? v : Date.parse(v));
  return Number.isNaN(d.getTime()) ? null : d;
};

export async function upsertTask(sql: Sql, raw: unknown, ctx: IngestContext = {}): Promise<IngestResult> {
  const p = genericTaskSchema.safeParse(raw);
  if (!p.success) return { ok: false, action: 'rejected' };
  const t = p.data;
  const status = t.status ? normalizeStatus(t.status) : t.end ? 'succeeded' : 'running';
  const start = toDate(t.start) ?? new Date();
  const end = toDate(t.end);
  const json = (v: unknown) => (v === undefined ? null : sql.json(v as never));
  await sql`
    insert into tasks (id, name, kind, status, status_reason, outcome_source, started_at, ended_at, actor, session_id, parent_id, attributes, output, error)
    values (${t.id}, ${t.name}, ${t.kind ?? 'task'}, ${status}, ${t.statusReason ?? null}, 'explicit', ${start}, ${end},
            ${t.actor ?? ctx.actor ?? null}, ${t.traceId ?? t.id},
            ${t.parentId ? sql`(select id from tasks where id = ${t.parentId})` : null},
            ${sql.json((t.attributes ?? {}) as never)}, ${json(t.output)}, ${json(t.error)})
    on conflict (id) do update set
      name = excluded.name, kind = excluded.kind, status = excluded.status, status_reason = excluded.status_reason,
      ended_at = excluded.ended_at, actor = coalesce(excluded.actor, tasks.actor),
      parent_id = coalesce(excluded.parent_id, tasks.parent_id),
      attributes = tasks.attributes || excluded.attributes,
      output = coalesce(excluded.output, tasks.output), error = coalesce(excluded.error, tasks.error)`;
  return { ok: true, action: 'upserted', taskId: t.id };
}
