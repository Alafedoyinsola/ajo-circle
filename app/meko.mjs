// Minimal client for the Meko MCP server (streamable HTTP, JSON-RPC). The key comes from .env only.
const URL_ = 'https://mcp.mekodata.ai/mcp';
// Retry only when the connection never opened: the request was not sent, so nothing can be saved twice.
async function dial(url, options) {
  for (let i = 0; ; i++) {
    try { return await fetch(url, { ...options, signal: AbortSignal.timeout(60_000) }); }
    catch (e) { if (i >= 3 || e.cause?.code !== 'UND_ERR_CONNECT_TIMEOUT') throw e; }
  }
}

export function client(keyName = 'MEKO_API_KEY') {
const key = process.env[keyName]?.trim();
let session, nextId = 1;

async function post(message) {
  const res = await dial(URL_, {
    method: 'POST',
    headers: {
      'content-type': 'application/json', accept: 'application/json, text/event-stream',
      authorization: `Bearer ${key}`, 'user-agent': 'contextcon-test/0.1',
      ...(session && { 'mcp-session-id': session, 'mcp-protocol-version': '2025-06-18' }),
    },
    body: JSON.stringify({ jsonrpc: '2.0', ...message }),
  });
  session ??= res.headers.get('mcp-session-id') ?? undefined;
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
  if (message.id === undefined) return;
  const replies = (res.headers.get('content-type') ?? '').includes('event-stream')
    ? text.split(/\r?\n\r?\n/).map(e => e.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5)).join('\n')).filter(s => s.trim()).map(s => JSON.parse(s))
    : [JSON.parse(text)];
  const reply = replies.find(r => r.id === message.id);
  if (!reply) throw new Error('No reply from Meko');
  if (reply.error) throw new Error(reply.error.message);
  return reply.result;
}

async function connect() {
  if (!key) throw new Error(keyName + ' is empty. Paste your key into contextcon/.env and save it.');
  await post({ id: nextId++, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'contextcon-test', version: '0.1' } } });
  await post({ method: 'notifications/initialized' });
}
const listTools = async () => (await post({ id: nextId++, method: 'tools/list' })).tools;
async function call(name, args = {}) {
  const r = await post({ id: nextId++, method: 'tools/call', params: { name, arguments: args } });
  const text = (r.content ?? []).map(c => c.text ?? '').join('\n');
  if (r.isError) throw new Error(`${name}: ${text.slice(0, 400)}`);
  try { return JSON.parse(text); } catch { return r.structuredContent ?? text; }
}
return { connect, listTools, call };
}
export const { connect, listTools, call } = client();
