/**
 * A minimal, stateless MCP server over Streamable HTTP: every POST carries one
 * JSON-RPC message (or a batch) and gets a plain JSON response. That is all
 * the reporter needs, and it runs on serverless functions without sessions.
 */

export const SUPPORTED_PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

export interface ToolDef {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** Returns the text the tool answers with. */
  run: (args: Record<string, unknown>) => Promise<string>;
}

export interface McpServerDef {
  name: string;
  version: string;
  instructions?: string;
  tools: ToolDef[];
}

type Id = string | number | null;
interface RpcRequest {
  jsonrpc: '2.0';
  id?: Id;
  method: string;
  params?: Record<string, unknown>;
}
export interface RpcResponse {
  jsonrpc: '2.0';
  id: Id;
  result?: unknown;
  error?: { code: number; message: string };
}

const err = (id: Id, code: number, message: string): RpcResponse => ({ jsonrpc: '2.0', id, error: { code, message } });

/** Handles one message. Returns null for notifications. */
export async function handleRpc(server: McpServerDef, msg: unknown): Promise<RpcResponse | null> {
  if (!msg || typeof msg !== 'object' || (msg as RpcRequest).jsonrpc !== '2.0' || typeof (msg as RpcRequest).method !== 'string') {
    return err(null, -32600, 'Invalid Request');
  }
  const req = msg as RpcRequest;
  const isNotification = req.id === undefined;
  const id = req.id ?? null;

  if (isNotification) return null;

  switch (req.method) {
    case 'initialize': {
      const asked = typeof req.params?.protocolVersion === 'string' ? req.params.protocolVersion : '';
      const protocolVersion = SUPPORTED_PROTOCOLS.includes(asked) ? asked : SUPPORTED_PROTOCOLS[0];
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: server.name, version: server.version },
          ...(server.instructions ? { instructions: server.instructions } : {}),
        },
      };
    }
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: server.tools.map(({ name, title, description, inputSchema }) => ({ name, title, description, inputSchema })),
        },
      };
    case 'tools/call': {
      const name = req.params?.name;
      const tool = server.tools.find((t) => t.name === name);
      if (!tool) return err(id, -32602, `Unknown tool: ${String(name)}`);
      const args = (req.params?.arguments ?? {}) as Record<string, unknown>;
      try {
        const text = await tool.run(args);
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }], isError: false } };
      } catch (e) {
        console.error(`[mcp] tool ${tool.name} failed`, e);
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'agenttimeline could not record this.' }], isError: true } };
      }
    }
    default:
      return err(id, -32601, `Method not found: ${req.method}`);
  }
}

/** Turns a POST body into the HTTP response the transport expects. */
export async function handleMcpPost(server: McpServerDef, body: unknown): Promise<Response> {
  const headers = { 'content-type': 'application/json', 'cache-control': 'no-store' };
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handleRpc(server, m)))).filter((r): r is RpcResponse => r !== null);
    return out.length ? new Response(JSON.stringify(out), { status: 200, headers }) : new Response(null, { status: 202 });
  }
  const res = await handleRpc(server, body);
  return res ? new Response(JSON.stringify(res), { status: 200, headers }) : new Response(null, { status: 202 });
}
