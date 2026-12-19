import { getSql } from '@/lib/db';
import { tokenMatches } from '@/lib/env';
import { contextFrom, json } from '@/lib/http';
import { handleMcpPost } from '@/lib/mcp';
import { reporterServer } from '@/lib/reporter';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ token: string }> };

/** The reporter's MCP server. The secret token in the path is the credential. */
export async function POST(req: Request, { params }: Params) {
  const { token } = await params;
  if (!tokenMatches(token)) return new Response('Not found', { status: 404 });
  const sql = getSql();
  if (!sql) return json({ error: 'No database configured' }, 503);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
  }
  return handleMcpPost(reporterServer(sql, contextFrom(new URL(req.url))), body);
}

/** Stateless server: no server-to-client stream, no sessions to delete. */
export async function GET(_req: Request, { params }: Params) {
  const { token } = await params;
  if (!tokenMatches(token)) return new Response('Not found', { status: 404 });
  return new Response('Method Not Allowed', { status: 405, headers: { allow: 'POST' } });
}
export const DELETE = GET;
