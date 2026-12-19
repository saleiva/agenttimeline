/**
 * Sends saved hook payloads to POST /api/ingest, so ingest can be tested
 * without running Claude. Usage:
 *   INGEST_TOKEN=... pnpm replay [file.json ...] [--url http://localhost:3000] [--fast]
 * Each file holds an array of hook events; "delay_ms" on an event waits before
 * sending it. Session ids get a fresh suffix per run so replays don't collide.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const urlIdx = args.indexOf('--url');
const base = urlIdx >= 0 ? args[urlIdx + 1]! : 'http://localhost:3000';
const fast = args.includes('--fast');
const files = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--url');
const dir = join(import.meta.dirname, '../fixtures/hook-events');
const list = files.length ? files : readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => join(dir, f));
const token = process.env.INGEST_TOKEN;
if (!token) {
  console.error('Set INGEST_TOKEN first.');
  process.exit(1);
}
const run = Date.now().toString(36);

for (const file of list) {
  const events = JSON.parse(readFileSync(file, 'utf8')) as Array<Record<string, unknown>>;
  console.log(`\n${file}`);
  for (const { delay_ms, ...ev } of events) {
    if (!fast && typeof delay_ms === 'number') await new Promise((r) => setTimeout(r, delay_ms));
    if (typeof ev.session_id === 'string') ev.session_id = `${ev.session_id}-${run}`;
    const outcome = ev.outcome as Record<string, unknown> | undefined;
    if (typeof outcome?.session_id === 'string') outcome.session_id = `${outcome.session_id}-${run}`;
    const res = await fetch(`${base}/api/ingest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(ev),
    });
    console.log(`  ${String(ev.event).padEnd(20)} ${res.status} ${await res.text()}`);
  }
}
