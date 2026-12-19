import { describe, expect, it } from 'vitest';
import { hookEventSchema, makeFixtures, normalizeStatus, rowToTask, timelineTaskSchema } from './index';

describe('fixtures', () => {
  it('validate against the TimelineTask schema', () => {
    const tasks = makeFixtures(Date.UTC(2026, 0, 1, 12));
    expect(tasks.length).toBeGreaterThan(50);
    for (const t of tasks) expect(() => timelineTaskSchema.parse(t)).not.toThrow();
  });
  it('include running, failed, nested and orphaned tasks', () => {
    const tasks = makeFixtures(Date.UTC(2026, 0, 1, 12));
    expect(tasks.some((t) => t.status === 'running')).toBe(true);
    expect(tasks.some((t) => t.status === 'failed')).toBe(true);
    expect(tasks.some((t) => t.parentId)).toBe(true);
    expect(tasks.some((t) => t.statusReason === 'orphaned')).toBe(true);
  });
  it('are deterministic for a seed', () => {
    const now = Date.UTC(2026, 0, 1, 12);
    expect(makeFixtures(now)).toEqual(makeFixtures(now));
  });
});

describe('normalizeStatus', () => {
  it('maps aliases and falls back to unknown', () => {
    expect(normalizeStatus('completed')).toBe('succeeded');
    expect(normalizeStatus('FAILED')).toBe('failed');
    expect(normalizeStatus('canceled')).toBe('cancelled');
    expect(normalizeStatus('weird')).toBe('unknown');
    expect(normalizeStatus(3)).toBe('unknown');
  });
});

describe('hookEventSchema', () => {
  it('drops unfilled template values and unknown fields', () => {
    const e = hookEventSchema.parse({ event: 'PreToolUse', skill: '${tool_input.skill}', agent_id: '', tool_input: { secret: 1 } });
    expect(e.event).toBe('PreToolUse');
    expect(e.skill).toBeUndefined();
    expect(e.agent_id).toBeUndefined();
    expect('tool_input' in e).toBe(false);
  });
});

describe('rowToTask', () => {
  it('maps the native row one to one', () => {
    const t = rowToTask({
      id: 's:t', name: 'x', kind: 'skill', status: 'running', status_reason: null, outcome_source: 'inferred',
      started_at: new Date(1000), ended_at: null, actor: null, session_id: 's', parent_id: null,
      attributes: { a: 1 }, output: null, error: null, updated_at: new Date(2000),
    });
    expect(t).toEqual({ id: 's:t', name: 'x', kind: 'skill', status: 'running', start: 1000, traceId: 's', attributes: { a: 1 },
      statusReason: undefined, end: undefined, actor: undefined, parentId: undefined, output: undefined, error: undefined });
  });
});
