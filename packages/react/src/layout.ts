import type { TimelineTask } from '@agenttimeline/core';
import { colorFor } from './colors';

export interface PlacedBar {
  task: TimelineTask;
  /** Sub-row inside the lane, from 0. */
  row: number;
  /** 0 for a root task, 1 for a skill called by it, and so on. */
  depth: number;
  /** Where the bar is drawn to: end, or now while running, or start for an orphan. */
  drawEnd: number;
  orphan: boolean;
}

export interface Lane {
  name: string;
  color: string;
  rows: number;
  bars: PlacedBar[];
}

/** Gap kept between bars that share a sub-row, in ms. */
const GAP_MS = 30_000;

/** Where a bar ends on screen. */
export function drawEndOf(t: TimelineTask, now: number): number {
  if (t.end != null) return Math.max(t.end, t.start);
  return t.status === 'running' ? Math.max(now, t.start) : t.start;
}

/**
 * One lane per root skill name. A skill called by another skill (parentId)
 * sits in its root ancestor's lane, in a sub-row under its parent's bar.
 * Overlapping tasks stack into sub-rows.
 */
export function layoutLanes(tasks: TimelineTask[], now: number): Lane[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const children = new Map<string, TimelineTask[]>();
  const roots: TimelineTask[] = [];
  const inCycle = (t: TimelineTask) => {
    const visited = new Set<string>([t.id]);
    for (let p = t.parentId ? byId.get(t.parentId) : undefined; p; p = p.parentId ? byId.get(p.parentId) : undefined) {
      if (visited.has(p.id)) return true;
      visited.add(p.id);
    }
    return false;
  };
  for (const t of tasks) {
    const p = t.parentId && t.parentId !== t.id && !inCycle(t) ? byId.get(t.parentId) : undefined;
    if (p) {
      const list = children.get(p.id) ?? [];
      list.push(t);
      children.set(p.id, list);
    } else {
      roots.push(t);
    }
  }
  const byStart = (a: TimelineTask, b: TimelineTask) => a.start - b.start || a.id.localeCompare(b.id);

  const laneMap = new Map<string, TimelineTask[]>();
  for (const r of roots) {
    const list = laneMap.get(r.name) ?? [];
    list.push(r);
    laneMap.set(r.name, list);
  }

  const lanes: Lane[] = [];
  for (const [name, laneRoots] of laneMap) {
    laneRoots.sort(byStart);
    // rowEnds[r] = intervals already taken in sub-row r
    const rowsTaken: Array<Array<[number, number]>> = [];
    const free = (row: number, a: number, b: number) =>
      (rowsTaken[row] ?? []).every(([x, y]) => b + GAP_MS <= x || a >= y + GAP_MS);
    const take = (row: number, a: number, b: number) => {
      while (rowsTaken.length <= row) rowsTaken.push([]);
      rowsTaken[row]!.push([a, b]);
    };
    const bars: PlacedBar[] = [];
    const seen = new Set<string>();
    const place = (t: TimelineTask, minRow: number, depth: number) => {
      if (seen.has(t.id)) return; // guards against parent cycles
      seen.add(t.id);
      const end = drawEndOf(t, now);
      let row = minRow;
      while (!free(row, t.start, end)) row++;
      take(row, t.start, end);
      bars.push({ task: t, row, depth, drawEnd: end, orphan: t.end == null && t.status !== 'running' });
      for (const c of (children.get(t.id) ?? []).sort(byStart)) place(c, row + 1, depth + 1);
    };
    for (const r of laneRoots) place(r, 0, 0);
    lanes.push({ name, color: colorFor(name), rows: Math.max(rowsTaken.length, 1), bars });
  }
  return lanes.sort((a, b) => a.name.localeCompare(b.name));
}
