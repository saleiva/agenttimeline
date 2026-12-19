/** Loads synthetic tasks (some still running) into DATABASE_URL. */
import { makeFixtures } from '@agenttimeline/core';
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Set DATABASE_URL first.');
  process.exit(1);
}
const sql = postgres(url, { prepare: false });
const tasks = makeFixtures(Date.now(), 6, Math.floor(Math.random() * 1000) + 1);
// parents before children, so the parent_id foreign key holds
tasks.sort((a, b) => Number(!!a.parentId) - Number(!!b.parentId));
for (const t of tasks) {
  await sql`
    insert into tasks (id, name, kind, status, status_reason, started_at, ended_at, actor, session_id, parent_id, attributes, output, error)
    values (${t.id}, ${t.name}, ${t.kind ?? 'skill'}, ${t.status}, ${t.statusReason ?? null}, ${new Date(t.start)},
            ${t.end != null ? new Date(t.end) : null}, ${t.actor ?? null}, ${t.traceId ?? t.id}, ${t.parentId ?? null},
            ${sql.json(t.attributes as never)}, ${t.output != null ? sql.json(t.output as never) : null},
            ${t.error != null ? sql.json(t.error as never) : null})
    on conflict (id) do nothing`;
}
console.log(`seeded ${tasks.length} tasks`);
await sql.end();
