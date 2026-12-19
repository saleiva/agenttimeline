/**
 * Applies supabase/migrations/*.sql to DATABASE_URL, in order, once each.
 * For any Postgres. On Supabase you can use `supabase db push` instead.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Set DATABASE_URL first.');
  process.exit(1);
}
const dir = join(import.meta.dirname, '../../../supabase/migrations');
const sql = postgres(url, { prepare: false, onnotice: () => {} });

await sql`create table if not exists agenttimeline_migrations (name text primary key, applied_at timestamptz not null default now())`;
const done = new Set((await sql<{ name: string }[]>`select name from agenttimeline_migrations`).map((r) => r.name));
for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  if (done.has(file)) continue;
  await sql.begin(async (tx) => {
    await tx.unsafe(readFileSync(join(dir, file), 'utf8'));
    await tx`insert into agenttimeline_migrations (name) values (${file})`;
  });
  console.log(`applied ${file}`);
}
console.log('migrations up to date');
await sql.end();
