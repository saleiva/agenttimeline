import { rowToTask, type TaskRow, type TimelineTask } from '@agenttimeline/core';
import type { Sql } from './db';
import { env } from './env';

const LIMIT = 5000;

/** Tasks overlapping [from, to], newest first, capped. */
export async function tasksInRange(sql: Sql, from: number, to?: number): Promise<TimelineTask[]> {
  const rows = await sql<TaskRow[]>`
    select * from tasks
    where (ended_at is null or ended_at >= ${new Date(from)})
      ${to != null ? sql`and started_at <= ${new Date(to)}` : sql``}
    order by started_at desc
    limit ${LIMIT}`;
  return rows.map(rowToTask);
}

/** Rows changed since a poll, plus everything still running. */
export async function tasksChangedSince(sql: Sql, since: number): Promise<TimelineTask[]> {
  // A short overlap covers writes that committed just after the last poll read the clock.
  const rows = await sql<TaskRow[]>`
    select * from tasks
    where updated_at > ${new Date(since - 10_000)} or status = 'running'
    order by started_at desc
    limit ${LIMIT}`;
  return rows.map(rowToTask);
}

export async function serverNow(sql: Sql): Promise<number> {
  const [r] = await sql<{ now: Date }[]>`select now() as now`;
  return r!.now.getTime();
}

let lastSweep = 0;

/** Closes tasks left running past the timeout as unknown / orphaned. Runs at most once a minute per instance. */
export async function sweepOrphans(sql: Sql, force = false): Promise<number> {
  const t = Date.now();
  if (!force && t - lastSweep < 60_000) return 0;
  lastSweep = t;
  const minutes = env.orphanTimeoutMinutes;
  const res = await sql`
    update tasks set status = 'unknown', status_reason = 'orphaned'
    where status = 'running' and started_at < now() - make_interval(mins => ${minutes})`;
  return res.count;
}
