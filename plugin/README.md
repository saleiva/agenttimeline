# agenttimeline-reporter

A Claude Code and Cowork plugin that reports every skill run to an
[agenttimeline](../README.md) server, so it shows up as a bar on the timeline.
No change to any skill is needed.

## What's inside

| File | Role |
| --- | --- |
| `.claude-plugin/plugin.json` | Plugin manifest. |
| `.claude-plugin/marketplace.json` | Makes this folder a one-plugin marketplace. |
| `.mcp.json` | The agenttimeline MCP server, at a URL that holds your secret token. |
| `hooks/hooks.json` | `mcp_tool` hooks that call `ingest_hook_event` on skill start, failure and end. |
| `scripts/session-context.sh` | Tells Claude the session id at start, for `report_task_outcome`. |

Hooks give the start, failure and end signals. Claude adds its own verdict with
the `report_task_outcome` tool, and the server's instructions ask it to.

## Install

1. Deploy agenttimeline (see the main README) and set `INGEST_TOKEN`.
2. Make a **private** copy of this folder: the URL in `.mcp.json` is a
   credential. Anyone with it can write tasks. Don't commit a real token to a
   public repository.
3. In the copy, edit `.mcp.json`:

   ```json
   "url": "https://your-app.vercel.app/mcp/<INGEST_TOKEN>?actor=<your-name>"
   ```

   `actor` is who ran the skill, shown on hover. Add `&surface=cowork` in a
   copy you install in Cowork if you want to tell the two apart.
4. Install it.
   - **Claude Code**: `/plugin marketplace add /path/to/your-copy`, then
     `/plugin install agenttimeline-reporter@agenttimeline`. A private GitHub
     repository works too: `/plugin marketplace add your-org/your-repo`.
   - **Cowork**: add the same private repository as a plugin marketplace, or
     upload the folder as a plugin, then install it. Add your agenttimeline
     host to Cowork's network allowlist.
5. Run any skill. It appears on the timeline within one polling cycle (5 s).

To rotate the token, change `INGEST_TOKEN` on the server and the URL here.

## Event mapping

Task id = `session_id:tool_use_id` (or `session_id:prompt_id` for a typed `/skill`).

| Hook | Change to `tasks` |
| --- | --- |
| `PreToolUse` on `Skill` | Insert: running, nested under the innermost open skill of the session |
| `UserPromptExpansion` | Same insert, for a skill typed as `/name` |
| `PostToolUseFailure` on `Skill` | Failed: skill failed to load |
| `PostToolUseFailure` on another tool | `error_count` goes up; the skill does not fail |
| `SubagentStop` | Closes a `context: fork` skill as succeeded, with the last message as output |
| `Stop` | Closes the session's open skills as succeeded, unless an outcome was reported |
| `StopFailure` | Failed, with the error type |
| `Interrupt` | Cancelled |
| `SessionEnd` | Anything still open becomes cancelled (best effort) |
| `report_task_outcome` | Claude's explicit verdict; wins over the inferred one |

There is no "skill finished" event: the Skill tool returns as soon as the
instructions load. So a skill without `context: fork` ends with its turn, and
its duration includes other work in that turn. Tasks left running past
`ORPHAN_TIMEOUT_MINUTES` are closed as `unknown` / `orphaned`.

## Privacy

Ingest keeps only whitelisted fields: event name, session, tool and skill
names, ids, error text and, for forked skills, the subagent's last message
(trimmed). It never stores skill arguments or prompts. Only the last folder
name of `cwd` is kept, as `project`.

## Still to confirm (the spike)

These come from the hooks reference, not yet from captured payloads:

- That the `Skill` matcher fires for skill calls, and that the skill name is
  in `tool_input.skill` (`tool_input.command` is sent as a fallback).
- Which end events fire in Cowork, and whether Cowork reaches the host.
- How `${path}` renders a missing field. Ingest treats empty strings and
  unfilled `${...}` values as missing either way.

If the `Skill` matcher doesn't fire, change it to `"*"`: ingest ignores
`PreToolUse` events for other tools.

## claude.ai chat

claude.ai doesn't run plugin hooks. Add the same MCP URL as a custom
connector; Claude then calls `start_task` and `report_task_outcome` itself.
That is best effort: it depends on Claude remembering to.
