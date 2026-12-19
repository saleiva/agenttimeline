import { describe, expect, it } from 'vitest';
import { makeFixtures, type TimelineTask } from '@agenttimeline/core';
import { layoutLanes } from './layout';
import { colorFor } from './colors';
import { tickStep, ticks, ZOOMS } from './scale';

const M = 60_000;
const task = (id: string, name: string, start: number, end?: number, extra: Partial<TimelineTask> = {}): TimelineTask => ({
  id, name, status: end == null ? 'running' : 'succeeded', start: start * M, end: end == null ? undefined : end * M, attributes: {}, ...extra,
});

describe('layoutLanes', () => {
  it('makes one lane per skill name, sorted', () => {
    const lanes = layoutLanes([task('1', 'b', 0, 5), task('2', 'a', 0, 5), task('3', 'b', 10, 12)], 20 * M);
    expect(lanes.map((l) => l.name)).toEqual(['a', 'b']);
    expect(lanes[1]!.bars).toHaveLength(2);
    expect(lanes[1]!.rows).toBe(1);
  });
  it('stacks overlapping tasks into sub-rows', () => {
    const [lane] = layoutLanes([task('1', 'a', 0, 10), task('2', 'a', 5, 15), task('3', 'a', 20, 25)], 30 * M);
    expect(lane!.bars.map((b) => b.row)).toEqual([0, 1, 0]);
    expect(lane!.rows).toBe(2);
  });
  it('puts a nested skill in its parent lane, under the parent', () => {
    const lanes = layoutLanes([task('p', 'outer', 0, 10), task('c', 'inner', 2, 6, { parentId: 'p' })], 20 * M);
    expect(lanes).toHaveLength(1);
    const c = lanes[0]!.bars.find((b) => b.task.id === 'c')!;
    expect(c.row).toBe(1);
    expect(c.depth).toBe(1);
  });
  it('treats a child whose parent is not loaded as a root', () => {
    const lanes = layoutLanes([task('c', 'inner', 2, 6, { parentId: 'missing' })], 20 * M);
    expect(lanes[0]!.name).toBe('inner');
  });
  it('draws running tasks to now and marks orphans', () => {
    const [lane] = layoutLanes([task('1', 'a', 0), task('2', 'a', 30, undefined, { status: 'unknown', statusReason: 'orphaned' })], 20 * M);
    expect(lane!.bars[0]!.drawEnd).toBe(20 * M);
    expect(lane!.bars[1]!.orphan).toBe(true);
  });
  it('survives a parent cycle', () => {
    const lanes = layoutLanes([task('a', 'x', 0, 5, { parentId: 'b' }), task('b', 'x', 1, 4, { parentId: 'a' })], 10 * M);
    expect(lanes.flatMap((l) => l.bars)).toHaveLength(2);
  });
  it('lays out the fixtures without overlaps in a sub-row', () => {
    const now = Date.UTC(2026, 0, 1, 12);
    for (const lane of layoutLanes(makeFixtures(now), now)) {
      const rows = new Map<number, Array<[number, number]>>();
      for (const b of lane.bars) {
        const list = rows.get(b.row) ?? [];
        for (const [x, y] of list) expect(b.drawEnd <= x || b.task.start >= y).toBe(true);
        list.push([b.task.start, b.drawEnd]);
        rows.set(b.row, list);
      }
    }
  });
});

describe('scale', () => {
  it('picks wider tick steps when zoomed out', () => {
    expect(tickStep(ZOOMS[0])).toBe(60);
    expect(tickStep(ZOOMS[7])).toBe(5);
  });
  it('generates ticks on step boundaries', () => {
    const from = new Date(2026, 0, 1, 9, 7).getTime();
    const ts = ticks(from, from + 60 * M, 15);
    expect(ts.map((t) => t.label)).toEqual(['09:15', '09:30', '09:45', '10:00']);
  });
});

describe('colorFor', () => {
  it('is stable for a name', () => {
    expect(colorFor('research')).toBe(colorFor('research'));
  });
});
