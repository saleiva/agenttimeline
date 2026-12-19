-- agenttimeline v1: one table of tasks. Plain SQL, runs on any Postgres 13+.

create type task_status as enum
  ('running', 'succeeded', 'failed', 'cancelled', 'unknown');

create table tasks (
  id              text primary key,          -- session_id:tool_use_id
  name            text not null,             -- skill name
  kind            text not null default 'skill',
  status          task_status not null default 'running',
  status_reason   text,                      -- why it failed or was cancelled
  outcome_source  text not null default 'inferred'
                  check (outcome_source in ('inferred', 'explicit')),
  started_at      timestamptz not null,
  ended_at        timestamptz,               -- null while running
  actor           text,                      -- user or agent that ran it
  session_id      text not null,
  parent_id       text references tasks(id) on delete set null, -- skill called by another skill
  attributes      jsonb not null default '{}', -- surface, repo, model, error_count
  output          jsonb,                     -- summary or result
  error           jsonb,                     -- error type and message
  updated_at      timestamptz not null default now() -- polling reads rows changed since
);

create index tasks_started_at_idx on tasks (started_at desc);
create index tasks_updated_at_idx on tasks (updated_at);
create index tasks_open_idx on tasks (session_id) where status = 'running';

-- Keep updated_at current for every writer, not only the app.
create function tasks_touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger tasks_touch_updated_at
  before update on tasks
  for each row execute function tasks_touch_updated_at();

-- Row level security on, with no policies: Supabase's public anon key reads
-- and writes nothing. Only the app's server, with its own credentials, does.
alter table tasks enable row level security;
