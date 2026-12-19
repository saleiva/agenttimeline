import { describe, expect, it } from 'vitest';
import { handleMcpPost, handleRpc, type McpServerDef } from './mcp';

const server: McpServerDef = {
  name: 'test',
  version: '1',
  instructions: 'be nice',
  tools: [
    { name: 'echo', description: 'echo', inputSchema: { type: 'object' }, run: async (a) => JSON.stringify(a) },
    { name: 'boom', description: 'fails', inputSchema: { type: 'object' }, run: async () => { throw new Error('x'); } },
  ],
};

describe('mcp', () => {
  it('initializes with the client protocol when supported', async () => {
    const r = await handleRpc(server, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
    expect(r?.result).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'test' }, instructions: 'be nice', capabilities: { tools: {} } });
    const r2 = await handleRpc(server, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } });
    expect((r2?.result as { protocolVersion: string }).protocolVersion).toBe('2025-11-25');
  });
  it('lists and calls tools', async () => {
    const list = await handleRpc(server, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect((list?.result as { tools: unknown[] }).tools).toHaveLength(2);
    const call = await handleRpc(server, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'echo', arguments: { a: 1 } } });
    expect(call?.result).toEqual({ content: [{ type: 'text', text: '{"a":1}' }], isError: false });
    const bad = await handleRpc(server, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'boom' } });
    expect((bad?.result as { isError: boolean }).isError).toBe(true);
  });
  it('answers notifications with 202 and unknown methods with an error', async () => {
    expect((await handleMcpPost(server, { jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202);
    const r = await handleRpc(server, { jsonrpc: '2.0', id: 5, method: 'nope' });
    expect(r?.error?.code).toBe(-32601);
    expect((await handleRpc(server, { foo: 1 }))?.error?.code).toBe(-32600);
  });
});
