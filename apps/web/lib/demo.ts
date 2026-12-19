import { makeFixtures, type TimelineTask } from '@agenttimeline/core';

const DAY = 86_400_000;

/**
 * Synthetic tasks for running without a database. Fixtures are generated once
 * per UTC day (so ids stay stable between polls) and cut at the current time,
 * which keeps the demo live: tasks start, run and finish as the clock moves.
 */
export function demoTasks(now: number, from: number, to?: number): TimelineTask[] {
  const anchor = Math.floor(now / DAY) * DAY + DAY;
  const all = makeFixtures(anchor, 48, Math.floor(anchor / DAY) % 1000);
  const out: TimelineTask[] = [];
  for (const t of all) {
    if (t.start > now) continue;
    let task = t;
    if (t.end != null && t.end > now) {
      task = { ...t, status: 'running', end: undefined, statusReason: undefined, output: undefined, error: undefined };
    } else if (t.status === 'running') {
      continue; // running at the anchor, but its end is unknown: skip
    }
    const end = task.end ?? now;
    if (end < from || (to != null && task.start > to)) continue;
    out.push(task);
  }
  return out;
}
