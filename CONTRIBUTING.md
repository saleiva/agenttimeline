# Contributing

Thanks for helping. A few ground rules keep the project generic and easy to run.

## Setup

```sh
pnpm install
pnpm dev            # viewer on synthetic demo data, no database needed
```

With a database (Docker via the Supabase CLI, or any Postgres 13+):

```sh
supabase start      # or point DATABASE_URL at your own Postgres
export DATABASE_URL=postgres://postgres:postgres@127.0.0.1:54322/postgres
pnpm db:migrate && pnpm db:seed
INGEST_TOKEN=dev pnpm dev
INGEST_TOKEN=dev pnpm replay     # sends saved hook payloads to /api/ingest
```

## Checks

```sh
pnpm typecheck
TEST_DATABASE_URL=postgres://…/a_throwaway_db pnpm test   # ingest tests need Postgres; they drop and recreate `tasks`
pnpm build && pnpm e2e
```

## Rules

- Keep it generic: no company-specific fields, names or data. Domain fields
  go in `attributes`, never in new columns.
- Fixtures use invented agents and topics only.
- Secrets and connection strings come from env vars.
- Schema changes are new files in `supabase/migrations`, plain SQL.
- The browser never talks to the database: reads go through `GET /api/tasks`,
  writes through `/mcp/<token>` and `POST /api/ingest`.
