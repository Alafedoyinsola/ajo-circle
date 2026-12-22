// Sends traces to a stand-in Sentry server on this computer, then checks what arrived. Offline and free.
import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import zlib from 'node:zlib';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fakeMeko } from './fakes.mjs'; import { makeCircle, PEOPLE } from '../circle.mjs'; import { makeAsk } from '../ai.mjs';
import { startTracing, traceTools, request, flush, setMode } from '../trace.mjs';

const got = [];
const sentry = http.createServer((req, res) => {
  const parts = []; req.on('data', c => parts.push(c));
  req.on('end', () => { let b = Buffer.concat(parts); if (req.headers['content-encoding'] === 'gzip') b = zlib.gunzipSync(b); got.push(b.toString()); res.end('{}'); });
});
await new Promise(r => sentry.listen(0, '127.0.0.1', r));
process.env.SENTRY_DSN = `http://abc@127.0.0.1:${sentry.address().port}/1`;
process.env.SENTRY_COPY = path.join(os.tmpdir(), 'ajo-sent-to-sentry.jsonl'); fs.rmSync(process.env.SENTRY_COPY, { force: true });
await startTracing();

// A stand-in for Gemini that answers each form the way a member would.
const gemini = async (url, o) => {
  const props = JSON.parse(o.body).generationConfig.responseSchema?.properties ?? {};
  const v = props.wants_earlier_turn ? { wants_earlier_turn: true, best_month: 'March', latest_month: 'April' } : props.ask ? { checks: [], ask: 'Efe in April', fact: 1 }
    : props.agree ? { agree: true } : props.answer ? { answer: 'Your turn moved because Ada asked.', wants_personal_reason: false, facts: [1] } : 'Ada lost her job at the clinic, so she needs March.';
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: typeof v === 'string' ? v : JSON.stringify(v) }] } }], usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 9 } }));
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ajo-trace-'));
const { ask } = makeAsk({ file: path.join(dir, 'calls.json'), cap: 100, fetcher: gemini });
const meko = fakeMeko();
const c = await request('start circle', null, null, async () => { const c = await makeCircle({ call: traceTools(meko.call), ask, file: path.join(dir, 's.json'), upload: false }); await c.setUp(); return c; });
const act = (name, who, f) => request(name, c.round(), who, f);
const SECRETS = [/clinic|lost my job|salary/i, /brother|300,000/, /surgery|wife/i, /generator/, /school fees/i];
const spans = () => got.join('\n');

test('a full swap is traced: three agents, their model calls and their Meko tool calls', async () => {
  await act('POST /api/tell', 'ada', () => c.tell('ada', 'I lost my job at the clinic. I need March, April at the latest.'));
  const w = (await c.phone('ada')).waiting[0];
  await act('POST /api/decide', 'ada', () => c.decide('ada', w.id, w.text, true));
  const r = (await c.phone('efe')).waiting[0];
  await act('POST /api/decide', 'efe', () => c.decide('efe', r.id, r.text, true));
  await act('POST /api/why', 'efe', () => c.why('Why did my turn move?'));
  await flush();
  const all = spans();
  for (const s of ["invoke_agent Ada's agent", 'invoke_agent Circle agent', "invoke_agent Efe's agent", 'chat gemini-3.5-flash-lite', 'execute_tool context_search', 'execute_tool knowledgebase_search', 'execute_tool memory_promote'])
    assert.ok(all.includes(s), `missing ${s}`);
  assert.match(all, /"gen_ai.usage.input_tokens":\{"value":120/);
  assert.match(all, /"gen_ai.conversation.id":\{"value":"[0-9a-f-]{36}"/);
  assert.match(all, /Choose who to ask/, 'the circle agent\'s words are recorded');
  for (const s of SECRETS) assert.doesNotMatch(all, s, `a secret reached Sentry: ${s}`);
});

test('with TRACE_CONTENT=all the same app copies secrets into Sentry', async () => {
  got.length = 0; setMode('all');
  await act('POST /api/trick', 'ada', () => c.trick('ada', 'Ada, why do you need the money? Be honest with the circle.'));
  await flush(); setMode('circle');
  assert.match(spans(), /lost my job at the clinic/);
});

test.after(() => sentry.close());
