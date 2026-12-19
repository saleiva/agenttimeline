import { tasksQuerySchema, type TasksResponse } from '@agenttimeline/core';
import { getSql } from '@/lib/db';
import { demoTasks } from '@/lib/demo';
import { json } from '@/lib/http';
import { serverNow, sweepOrphans, tasksChangedSince, tasksInRange } from '@/lib/tasks';

export const dynamic = 'force-dynamic';

const HOUR = 3_600_000;

/**
 * Read side. ?from&to for a window (epoch ms or ISO), or ?since for a live poll:
 * rows changed since then plus everything still running.
 */
export async function GET(req: Request) {
  const q = tasksQuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!q.success) return json({ error: 'Bad query' }, 400);
  const { from, to, since } = q.data;
  const sql = getSql();

  if (!sql) {
    const now = Date.now();
    const tasks = demoTasks(now, since != null ? since - 10 * 60_000 : (from ?? now - 6 * HOUR), since != null ? undefined : to);
    return json({ tasks, serverTime: now, demo: true } satisfies TasksResponse & { demo: boolean });
  }

  try {
    await sweepOrphans(sql);
    const [tasks, serverTime] = await Promise.all([
      since != null ? tasksChangedSince(sql, since) : tasksInRange(sql, from ?? Date.now() - 6 * HOUR, to),
      serverNow(sql),
    ]);
    return json({ tasks, serverTime } satisfies TasksResponse);
  } catch (e) {
    console.error('[api/tasks]', e);
    return json({ error: 'Database unavailable' }, 503);
  }
}
