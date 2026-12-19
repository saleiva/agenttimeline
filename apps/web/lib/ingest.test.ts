/**
 * Ingest against a real Postgres. Set TEST_DATABASE_URL (a throwaway database:
 * the tasks table is dropped and recreated). Skipped when it is not set.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ingestHookEvent, reportOutcome, startChatTask, upsertTask } from './ingest';
import { sweepOrphans, tasksChangedSince, tasksInRange } from './tasks';

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

d('ingest', () => {
  const sql = postgres(url ?? 'postgres://invalid', { prepare: false, onnotice: () => {} });
  const row = async (id: string) => (await sql`select * from tasks where id = ${id}`)[0];

  beforeAll(async () => {
    await sql.unsafe('drop table if exists tasks cascade; drop type if exists task_status cascade; drop function if exists tasks_touch_updated_at cascade;');
    const dir = join(import.meta.dirname, '../../../supabase/migrations');
    for (const f of readdirSync(dir).sort()) await sql.unsafe(readFileSync(join(dir, f), 'utf8'));
  });
  beforeEach(async () => {
    await sql`truncate tasks`;
    delete process.env.IGNORE_SKILLS;
  });
  afterAll(() => sql.end());

  const pre = (session: string, tool_use_id: string, skill: string, extra = {}) =>
    ingestHookEvent(sql, { event: 'PreToolUse', session_id: session, tool_name: 'Skill', tool_use_id, skill, ...extra }, { actor: 'ana' });

  it('starts a skill task with a deterministic id, idempotently', async () => {
    expect((await pre('s1', 't1', 'research', { cwd: '/home/x/acme' })).action).toBe('started');
    expect((await pre('s1', 't1', 'research')).action).toBe('duplicate');
    const r = await row('s1:t1');
    expect(r).toMatchObject({ name: 'research', kind: 'skill', status: 'running', actor: 'ana', session_id: 's1' });
    expect(r!.attributes).toMatchObject({ project: 'acme', error_count: 0 });
    expect((await sql`select count(*)::int as n from tasks`)[0]!.n).toBe(1);
  });

  it('drops unfilled template values and ignores other tools', async () => {
    expect((await pre('s1', 't1', '${tool_input.skill}')).action).toBe('unmatched');
    expect((await ingestHookEvent(sql, { event: 'PreToolUse', session_id: 's1', tool_name: 'Bash', tool_use_id: 'x' })).action).toBe('ignored');
  });

  it('skips skills on the ignore list', async () => {
    process.env.IGNORE_SKILLS = 'Noisy, other';
    expect((await pre('s1', 't1', 'noisy')).action).toBe('ignored');
  });

  it('nests a skill under the open one and closes both at Stop', async () => {
    await pre('s1', 't1', 'outer');
    await pre('s1', 't2', 'inner');
    expect((await row('s1:t2'))!.parent_id).toBe('s1:t1');
    const r = await ingestHookEvent(sql, { event: 'Stop', session_id: 's1' });
    expect(r.count).toBe(2);
    expect((await row('s1:t1'))!.status).toBe('succeeded');
    expect((await row('s1:t1'))!.ended_at).toBeInstanceOf(Date);
  });

  it('fails a skill that failed to load, and counts other tool errors', async () => {
    await pre('s1', 't1', 'a');
    await ingestHookEvent(sql, { event: 'PostToolUseFailure', session_id: 's1', tool_name: 'Bash', error: 'exit 1' });
    await ingestHookEvent(sql, { event: 'PostToolUseFailure', session_id: 's1', tool_name: 'Bash', error: 'exit 1' });
    expect((await row('s1:t1'))!.attributes.error_count).toBe(2);
    expect((await row('s1:t1'))!.status).toBe('running');
    await ingestHookEvent(sql, { event: 'PostToolUseFailure', session_id: 's1', tool_name: 'Skill', tool_use_id: 't1', error: 'nope' });
    expect((await row('s1:t1'))!).toMatchObject({ status: 'failed', status_reason: 'skill failed to load' });
  });

  it('maps StopFailure, Interrupt and SessionEnd', async () => {
    await pre('a', 't', 'x');
    await ingestHookEvent(sql, { event: 'StopFailure', session_id: 'a', error: 'rate_limit' });
    expect((await row('a:t'))!).toMatchObject({ status: 'failed', status_reason: 'rate_limit', error: { type: 'rate_limit' } });
    await pre('b', 't', 'x');
    await ingestHookEvent(sql, { event: 'Interrupt', session_id: 'b' });
    expect((await row('b:t'))!).toMatchObject({ status: 'cancelled', status_reason: 'interrupted' });
    await pre('c', 't', 'x');
    await ingestHookEvent(sql, { event: 'SessionEnd', session_id: 'c', reason: 'logout' });
    expect((await row('c:t'))!).toMatchObject({ status: 'cancelled', status_reason: 'session ended: logout' });
  });

  it('records typed /skill commands', async () => {
    await ingestHookEvent(sql, { event: 'UserPromptExpansion', session_id: 's1', prompt_id: 'p1', command_name: '/draft-reply' });
    expect((await row('s1:p1'))!.name).toBe('draft-reply');
  });

  it('closes a forked skill at SubagentStop with its last message', async () => {
    await pre('s1', 't1', 'enrich');
    await pre('s1', 't2', 'inner', { agent_id: 'ag1', agent_type: 'enrich' });
    await ingestHookEvent(sql, { event: 'SubagentStop', session_id: 's1', agent_id: 'ag1', agent_type: 'enrich', last_assistant_message: 'done!' });
    expect((await row('s1:t1'))!).toMatchObject({ status: 'succeeded', output: { summary: 'done!' } });
    expect((await row('s1:t2'))!.status).toBe('succeeded');
  });

  it('lets an explicit outcome win over the end-of-turn guess', async () => {
    await pre('s1', 't1', 'report');
    const r = await reportOutcome(sql, { skill: 'report', session_id: 's1', status: 'failed', summary: 'Missing data for March' });
    expect(r.ok).toBe(true);
    await ingestHookEvent(sql, { event: 'Stop', session_id: 's1' });
    expect((await row('s1:t1'))!).toMatchObject({ status: 'failed', outcome_source: 'explicit', status_reason: 'Missing data for March' });
  });

  it('matches an outcome without a session by skill and actor', async () => {
    await pre('s1', 't1', 'report');
    expect((await reportOutcome(sql, { skill: 'report', status: 'succeeded', summary: 'ok' }, { actor: 'ana' })).ok).toBe(true);
    expect((await row('s1:t1'))!.status).toBe('succeeded');
    expect((await reportOutcome(sql, { skill: 'nothing', status: 'succeeded' })).ok).toBe(false);
  });

  it('supports the chat fallback', async () => {
    const r = await startChatTask(sql, { name: 'summarize' }, { actor: 'li' });
    await reportOutcome(sql, { task_id: r.taskId, status: 'succeeded' });
    expect((await row(r.taskId!))!).toMatchObject({ status: 'succeeded', actor: 'li', name: 'summarize' });
  });

  it('upserts generic tasks from other agents', async () => {
    await upsertTask(sql, { id: 'job-1', name: 'nightly-sync', kind: 'job', status: 'running', start: Date.now() - 1000 });
    await upsertTask(sql, { id: 'job-1', name: 'nightly-sync', kind: 'job', status: 'completed', end: Date.now(), parentId: 'missing' });
    expect((await row('job-1'))!).toMatchObject({ status: 'succeeded', kind: 'job', parent_id: null });
  });

  it('sweeps orphans and serves reads', async () => {
    await sql`insert into tasks (id, name, session_id, started_at) values ('old', 'x', 's', now() - interval '5 hours')`;
    await pre('s1', 't1', 'fresh');
    expect(await sweepOrphans(sql, true)).toBe(1);
    expect((await row('old'))!).toMatchObject({ status: 'unknown', status_reason: 'orphaned' });
    const range = await tasksInRange(sql, Date.now() - 10 * 3600_000);
    expect(range.map((t) => t.id).sort()).toEqual(['old', 's1:t1']);
    const since = await tasksChangedSince(sql, Date.now() + 60_000);
    expect(since.map((t) => t.id)).toEqual(['s1:t1']); // only the running one
  });
});
