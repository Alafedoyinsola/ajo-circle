// Local web server for the demo. It answers only this computer: the member picker is not a login.
import http from 'node:http'; import fs from 'node:fs';
import { client } from './meko.mjs'; import { makeAsk } from './ai.mjs'; import { makeCircle } from './circle.mjs';
import { startTracing, traceTools, request } from './trace.mjs';
const PORT = Number(process.env.PORT ?? 4173), data = new URL('./data/', import.meta.url);
fs.mkdirSync(data, { recursive: true });
const { ask, left } = makeAsk({ file: new URL('ai-calls.json', data), cap: Number(process.env.AI_CALL_LIMIT ?? 50) });
const meko = client();
if (await startTracing()) console.log(`Sending traces to Sentry (words recorded: ${process.env.TRACE_CONTENT ?? 'circle'})`);
let circle, problem;
async function start() {
  try { await meko.connect(); await request('start circle', null, null, async () => { const c = await makeCircle({ call: traceTools(meko.call), ask, file: new URL('state.json', data) }); await c.setUp(); circle = c; }); problem = null; console.log('Circle ready'); }
  catch (e) { problem = e.message; console.error('Not ready:', e.message); setTimeout(start, 5000); }
}
start();
const page = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'], '/icon.svg': ['icon.svg', 'image/svg+xml'] };
const posts = {
  tell: b => circle.tell(b.who, b.message), decide: b => circle.decide(b.who, b.id, b.text, b.yes === true), why: b => circle.why(b.question),
  trick: b => circle.trick(b.who, b.message), reset: () => circle.reset(), resume: () => circle.resume(),
};
http.createServer(async (req, res) => {
  const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  try {
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) return send(403, { error: 'This demo runs on this computer only' });
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && page[url.pathname]) {
      const [f, type] = page[url.pathname];
      res.writeHead(200, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'content-security-policy': "default-src 'self'" });
      return res.end(fs.readFileSync(new URL(`./public/${f}`, import.meta.url)));
    }
    if (!url.pathname.startsWith('/api/')) return send(404, { error: 'Not found' });
    if (!circle) return send(503, { error: problem ? `Cannot reach Meko yet: ${problem}` : 'Opening the circle…', starting: true });
    if (req.method === 'GET' && url.pathname === '/api/view') return send(200, { ...circle.view(), aiLeft: left() });
    if (req.method === 'GET' && url.pathname === '/api/phone') return send(200, await circle.phone(url.searchParams.get('who')));
    const act = url.pathname.slice(5);
    if (req.method !== 'POST' || !Object.hasOwn(posts, act)) return send(404, { error: 'Not found' });
    if (!/^application\/json/.test(req.headers['content-type'] ?? '')) return send(415, { error: 'Send JSON' });
    let raw = ''; for await (const c of req) { raw += c; if (raw.length > 10_000) return send(413, { error: 'Too long' }); }
    const body = JSON.parse(raw || '{}');
    send(200, (await request(`POST /api/${act}`, circle.round(), typeof body.who === 'string' ? body.who : null, () => posts[act](body))) ?? {});
  } catch (e) { console.error(req.url, e.message); send(400, { error: e.message === 'fetch failed' ? 'The connection dropped. Please try again.' : e.message.slice(0, 200) }); }
}).listen(PORT, '127.0.0.1', () => console.log(`Open http://localhost:${PORT}`));
