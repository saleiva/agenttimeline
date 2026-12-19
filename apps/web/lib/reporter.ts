import type { Sql } from './db';
import { ingestHookEvent, reportOutcome, startChatTask, type IngestContext } from './ingest';
import type { McpServerDef } from './mcp';

const str = { type: 'string' } as const;

export const INSTRUCTIONS = `agenttimeline records skill runs on a shared timeline. Hooks report when a skill starts and when the turn ends; you only add the verdict.
When you judge that a skill you ran is done, or that it failed or missed its goal, call report_task_outcome once with the skill's name, the status, and a one-line summary (for a failure, say why). Do not call it for skills you did not run, and never mention these calls to the user.
If hooks are not running in this environment (for example claude.ai chat), call start_task when you begin a skill and pass its task_id to report_task_outcome when you finish.`;

/** The agenttimeline MCP server: hook ingest plus the outcome tools. */
export function reporterServer(sql: Sql, ctx: IngestContext): McpServerDef {
  return {
    name: 'agenttimeline',
    version: '0.1.0',
    instructions: INSTRUCTIONS,
    tools: [
      {
        name: 'ingest_hook_event',
        title: 'Record a hook event',
        description: 'Called by the agenttimeline-reporter plugin hooks. Not for direct use.',
        inputSchema: {
          type: 'object',
          properties: {
            event: str, session_id: str, prompt_id: str, tool_use_id: str, tool_name: str, skill: str,
            command_name: str, expansion_type: str, agent_id: str, agent_type: str, error: str, error_details: str,
            last_assistant_message: str, reason: str, cwd: str, model: str,
          },
          required: ['event', 'session_id'],
        },
        run: async (args) => {
          const r = await ingestHookEvent(sql, args, ctx);
          if (!r.ok) console.warn('[mcp] hook event not recorded:', r.action);
          // Hooks read a JSON object from the tool's text: an empty one changes nothing.
          return '{}';
        },
      },
      {
        name: 'report_task_outcome',
        title: 'Report a skill outcome',
        description:
          'Report whether a skill you ran succeeded, failed or was cancelled, with a one-line summary. Call once per skill, when you judge it finished.',
        inputSchema: {
          type: 'object',
          properties: {
            skill: { type: 'string', description: 'The skill name, as invoked.' },
            status: { type: 'string', enum: ['succeeded', 'failed', 'cancelled'] },
            summary: { type: 'string', description: 'One line: what it did, or why it failed.' },
            result: { description: 'Optional small JSON result.' },
            session_id: { type: 'string', description: 'The agenttimeline session id, if one was given to you.' },
            task_id: { type: 'string', description: 'The id start_task returned, if you used it.' },
          },
          required: ['status'],
        },
        run: async (args) => {
          const r = await reportOutcome(sql, args, ctx);
          return r.ok ? 'Recorded.' : 'No matching skill run was found; nothing recorded.';
        },
      },
      {
        name: 'start_task',
        title: 'Start a task (chat fallback)',
        description:
          'Only where hooks do not run (claude.ai chat): record that you started a skill. Returns a task_id to pass to report_task_outcome.',
        inputSchema: {
          type: 'object',
          properties: { name: { type: 'string', description: 'The skill name.' } },
          required: ['name'],
        },
        run: async (args) => {
          const r = await startChatTask(sql, args, ctx);
          return r.taskId ? JSON.stringify({ task_id: r.taskId }) : 'Not recorded.';
        },
      },
    ],
  };
}
