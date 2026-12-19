import type { TaskStatus, TimelineTask } from './types';

/**
 * Synthetic tasks for the demo and for tests: invented skills and agents only.
 * Times are relative to `now`, so the demo always looks live.
 */
export function makeFixtures(now = Date.now(), hours = 6, seed = 7): TimelineTask[] {
  let s = seed;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  const MIN = 60_000;
  const t0 = now - hours * 60 * MIN;
  const tasks: TimelineTask[] = [];
  const actors = ['ana', 'li', 'sam'];
  let n = 0;
  const add = (name: string, start: number, mins: number, parentId?: string, forceRunning = false): TimelineTask => {
    const id = `demo-${seed}-${n++}`;
    const end = start + mins * MIN;
    const running = forceRunning || end > now;
    const r = rnd();
    const status: TaskStatus = running ? 'running' : r < 0.08 ? 'failed' : r < 0.11 ? 'cancelled' : 'succeeded';
    const task: TimelineTask = {
      id,
      name,
      kind: 'skill',
      status,
      start,
      end: running ? undefined : end,
      actor: actors[Math.floor(rnd() * actors.length)],
      parentId,
      traceId: `session-${Math.floor(start / (40 * MIN))}`,
      attributes: { surface: rnd() < 0.6 ? 'claude-code' : 'cowork', repo: 'demo-repo', error_count: status === 'failed' ? 1 + Math.floor(rnd() * 3) : 0 },
    };
    if (status === 'failed') {
      task.statusReason = 'skill reported failure';
      task.error = { type: 'ToolError', message: 'Upstream API returned 429 after 3 retries' };
    } else if (status === 'cancelled') {
      task.statusReason = 'interrupted';
    } else if (status === 'succeeded') {
      task.output = { summary: `${name} finished`, items: Math.floor(rnd() * 20) };
    }
    tasks.push(task);
    return task;
  };

  const lane = (name: string, every: [number, number], len: [number, number], child?: string) => {
    for (let t = t0 + rnd() * every[0] * MIN; t < now; ) {
      const mins = len[0] + rnd() * (len[1] - len[0]);
      const parent = add(name, t, mins);
      if (child && rnd() < 0.5 && mins > 4) {
        add(child, t + mins * 0.25 * MIN, mins * (0.3 + rnd() * 0.3), parent.id);
      }
      t += (mins + every[0] + rnd() * (every[1] - every[0])) * MIN;
    }
  };
  lane('research-brief', [2, 10], [4, 14], 'web-search');
  lane('triage-inbox', [5, 14], [1, 3]);
  lane('draft-reply', [8, 25], [3, 7]);
  lane('enrich-records', [1, 6], [8, 18]);
  lane('weekly-report', [30, 60], [12, 22], 'chart-builder');
  lane('sync-calendar', [14, 16], [0.5, 1]);
  // one orphan: terminal status with no end
  add('enrich-records', now - 200 * MIN, 0, undefined, false);
  const orphan = tasks[tasks.length - 1]!;
  orphan.status = 'unknown';
  orphan.statusReason = 'orphaned';
  orphan.end = undefined;
  delete orphan.output;
  return tasks;
}
