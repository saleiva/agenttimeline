import { getSql } from '@/lib/db';
import { tokenMatches } from '@/lib/env';
import { contextFrom, json } from '@/lib/http';
import { ingestHookEvent, reportOutcome, upsertTask } from '@/lib/ingest';

export const dynamic = 'force-dynamic';

/**
 * Write side for anything that isn't the MCP connector: Claude Code http hooks,
 * other agent frameworks, scheduled jobs. Bearer token = INGEST_TOKEN.
 * Body: a hook event ({event, session_id, ...}), {outcome: {...}} or {task: {...}}.
 */
export async function POST(req: Request) {
  const auth = req.headers.get('authorization');
  if (!tokenMatches(auth?.replace(/^Bearer\s+/i, ''))) return json({ error: 'Unauthorized' }, 401);
  const sql = getSql();
  if (!sql) return json({ error: 'No database configured' }, 503);
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }
  if (!body || typeof body !== 'object') return json({ error: 'Body must be an object' }, 400);
  const ctx = contextFrom(new URL(req.url));
  const r = body.task
    ? await upsertTask(sql, body.task, ctx)
    : body.outcome
      ? await reportOutcome(sql, body.outcome, ctx)
      : await ingestHookEvent(sql, body, ctx);
  return json(r, r.action === 'rejected' ? 400 : 200);
}
