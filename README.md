# agenttimeline

A live, trace-style timeline of agent tasks. Every skill run in Claude Code or
Cowork becomes a bar in its skill's lane: striped while it runs, solid when it
succeeds, dimmed with a dented end when it fails. The view follows the clock
and scrolls back through history.

![agenttimeline](docs/screenshot.png)

- **Viewer**: Next.js app, one full-screen view, dark theme, 5 s live polling.
- **Data**: one Postgres table, `tasks`, reached only through the app's API.
- **Reporter**: the [`agenttimeline-reporter`](plugin/README.md) plugin turns
  Claude Code and Cowork hook events into rows, with no change to the skills.

MIT licensed. Nothing in here is tied to one company: Supabase is only where
the reference deploy keeps its Postgres.

## Quick start (demo data, no database)

```sh
pnpm install
pnpm dev        # http://localhost:3000
```

Without `DATABASE_URL`, the API serves synthetic tasks that start, run and
finish as the clock moves.

## Run with a database

```sh
supabase start                     # Postgres in Docker; or use any Postgres 13+
cp apps/web/.env.example apps/web/.env.local   # then edit
export DATABASE_URL=postgres://postgres:postgres@127.0.0.1:54322/postgres
pnpm db:migrate                    # applies supabase/migrations
pnpm db:seed                       # optional: synthetic tasks, some running
INGEST_TOKEN=dev pnpm dev
INGEST_TOKEN=dev pnpm replay       # replays saved hook payloads into /api/ingest
```

To see real skill runs, load the plugin from `plugin/` in Claude Code with its
MCP URL set to `http://localhost:3000/mcp/dev`. Cowork can't reach
localhost: use a tunnel or a Vercel preview deploy.

## Deploy (Supabase + Vercel)

1. Create a Supabase project. Apply the migration with `supabase db push`, or
   `DATABASE_URL=<direct connection string> pnpm db:migrate`.
2. Import this repository in Vercel with **Root Directory** `apps/web`.
3. Set the environment variables:

   | Variable | |
   | --- | --- |
   | `DATABASE_URL` | Supabase **transaction pooler** string (port 6543). The app turns prepared statements off for it. |
   | `INGEST_TOKEN` | A long random secret. The MCP URL is `/mcp/<INGEST_TOKEN>`. |
   | `VIEWER_PASSWORD` | Optional, recommended: protects the viewer and `GET /api/tasks` with HTTP Basic auth. |
   | `IGNORE_SKILLS` | Optional: comma-separated skill names that ingest drops. |
   | `ORPHAN_TIMEOUT_MINUTES` | Optional: running tasks older than this close as orphaned. Default 120. |

4. Install the reporter plugin from a private copy with your URL (see
   [plugin/README.md](plugin/README.md)).

Row level security is on for `tasks` with no policies, so Supabase's public
anon key can read nothing. Only the app's server touches the table.

## API

| Route | |
| --- | --- |
| `GET /api/tasks?from=&to=` | Tasks overlapping a window (epoch ms or ISO). Default: the last 6 hours. |
| `GET /api/tasks?since=` | Live poll: rows changed since `serverTime` of the last response, plus everything running. |
| `POST /mcp/<token>` | The reporter's MCP server (Streamable HTTP, stateless): `ingest_hook_event`, `report_task_outcome`, `start_task`. Add `?actor=name` to set who ran it. |
| `POST /api/ingest` | `Authorization: Bearer <token>`. Body is a hook event, `{ "outcome": {...} }`, or `{ "task": {...} }` for other agents and jobs. |

A generic task from any agent or job:

```sh
curl -X POST https://your-app/api/ingest -H "Authorization: Bearer $INGEST_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"task":{"id":"nightly-42","name":"nightly-sync","kind":"job","status":"running","actor":"scheduler"}}'
```

Send it again with `"status":"succeeded"` (or `failed`, `cancelled`) and an
`end` time to close it.

## Data model

The viewer renders one shape, `TimelineTask`, loosely modelled on an
OpenTelemetry span. The native `tasks` table maps onto it one to one; see
[`packages/core/src/types.ts`](packages/core/src/types.ts) and
[`supabase/migrations`](supabase/migrations).

| Column | Type | TimelineTask |
| --- | --- | --- |
| `id` | text, `session_id:tool_use_id` | `id` |
| `name` | text | `name` (lane and colour) |
| `kind` | text | `kind` |
| `status` | enum running / succeeded / failed / cancelled / unknown | `status` |
| `status_reason` | text | `statusReason` (`orphaned` for swept rows) |
| `started_at`, `ended_at` | timestamptz | `start`, `end` |
| `actor` | text | `actor` |
| `session_id` | text | `traceId` |
| `parent_id` | text | `parentId` (a skill called by another skill) |
| `attributes` | jsonb | `attributes` (surface, project, error_count…) |
| `output`, `error` | jsonb | `output`, `error` |

Domain fields never become columns: put them in `attributes`.

## Using the timeline in your own app

```tsx
import { Timeline } from '@agenttimeline/react';
import '@agenttimeline/react/timeline.css';

<Timeline tasks={tasks} now={Date.now()} from={Date.now() - 6 * 3600_000} />
```

Update `now` every few seconds; bars and the now line glide between updates.

## Using it

- Scroll sideways through history; older tasks load as you reach the left edge.
- Zoom with the − / + control or the `-` and `+` keys (eight levels, 3 to 80 px a minute).
- At the right edge the view follows the clock; scroll back to stop, return to resume.
- Hover or focus a bar for its details. Arrow keys move between bars.

## Repository

```
packages/core     TimelineTask types, zod schemas, fixtures
packages/react    <Timeline>, layout and time scale
apps/web          Next.js viewer, GET /api/tasks, /mcp/<token>, POST /api/ingest
plugin/           agenttimeline-reporter for Claude Code and Cowork
supabase/         migrations (plain SQL)
```

## Status

v0.1. Deferred: detail panel, filters, search, group-by, other data sources,
OTel import, OAuth for the MCP server, a Canvas renderer for 50k+ tasks.

## License

[MIT](LICENSE)
