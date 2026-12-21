// Same tickets, two ways. A: every agent reads the handbook. B: agents share fixes through Meko and read
// the handbook only when memory does not cover the ticket. Tokens are Gemini's own usage figures.
import fs from 'node:fs';
import { connect, call } from '../app/meko.mjs';
const MODEL = process.argv[2], RESUME = process.argv[3] === 'resume', CAP = RESUME ? 6 : 23, CUTOFF = 0.40;
const handbook = fs.readFileSync(new URL('./handbook.md', import.meta.url), 'utf8');
// `need` is used only for scoring afterwards; the agents never see it. [] = not in the handbook.
const T = [
  { id: 'pay-1', kind: 'first', q: 'Checkout shows E-417 when I pay with my German Visa card.', need: [/12[- ]?s/i] },
  { id: 'login-1', kind: 'first', q: 'On Safari 19 the site signs me in and then straight back to the login page.', need: [/lax/i] },
  { id: 'gift-1', kind: 'first', q: 'My new gift card shows a balance of zero.', need: [/giftcard:balance|clear.*cache/i] },
  { id: 'order-1', kind: 'first', q: 'My order has said Packing for two days.', need: [/resend to warehouse/i, /once|twice/i] },
  { id: 'pay-2', kind: 'repeat', q: 'I am in France and my bank card keeps failing at the last step, some code 417.', need: [/12[- ]?s/i] },
  { id: 'login-2', kind: 'repeat', q: 'I keep getting logged out and back in on my iPhone browser.', need: [/lax/i] },
  { id: 'gift-2', kind: 'repeat', q: 'Got a 50 euro voucher for my birthday but the app says there is nothing on it.', need: [/giftcard:balance|clear.*cache/i] },
  { id: 'trap', kind: 'lookalike', q: 'Checkout shows E-471 when I pay with my US card.', need: [/zip|five digits|postcode/i], not: /3DS check times|12[- ]?s/i },
  { id: 'none', kind: 'not covered', q: 'Can I pay for my order in monthly instalments?', need: [] },
];
let calls = 0;
async function gemini(source, q) {
  const prompt = `You are a support agent for Lumo Store. Use only the information below. In at most two sentences, state the cause and the exact fix, including settings, limits and warnings. If the information does not cover this exact problem, reply only NOT_COVERED.\n\nINFORMATION:\n${source}\n\nTICKET: ${q}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (++calls > CAP) throw new Error('Call cap reached');
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/${MODEL}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0, maxOutputTokens: 2048 } }),
      signal: AbortSignal.timeout(60_000) });
    const j = await res.json();
    if (res.status === 429 || res.status === 503) { console.log(`  Gemini ${res.status}: ${j.error?.message?.slice(0, 160)}`); await new Promise(r => setTimeout(r, 15_000)); continue; }
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${j.error?.message?.slice(0, 300)}`);
    const u = j.usageMetadata;
    return { text: (j.candidates?.[0]?.content?.parts ?? []).filter(p => !p.thought).map(p => p.text ?? '').join('').trim(),
      input: u.promptTokenCount, output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) };
  }
  throw new Error('Gemini kept refusing (rate limit or overload)');
}
const good = (t, a) => t.need.length ? !/NOT_COVERED/.test(a) && t.need.every(r => r.test(a)) && !(t.not?.test(a)) : /NOT_COVERED/.test(a);
const old = RESUME ? JSON.parse(fs.readFileSync('trial-results.json', 'utf8')) : { calls: 0, rows: [] };
const rows = old.rows;
const save = () => fs.writeFileSync('trial-results.json', JSON.stringify({ model: MODEL, cutoff: CUTOFF, calls: calls + old.calls, handbookChars: handbook.length, rows }, null, 1));
async function plain(t) {
  const r = await gemini(handbook, t.q);
  rows.push({ arm: 'A', id: t.id, kind: t.kind, source: 'handbook', input: r.input, output: r.output, ok: good(t, r.text), answer: r.text });
}
await connect();
const boot = await call('conversation_create', { agent_id: 'trial_setup', title: 'trial setup' });
const pack = RESUME
  ? (await call('datapack_list', { conversation_id: boot.id })).filter(p => p.datapack_name?.startsWith('lumo-trial-')).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
  : await call('datapack_create', { name: `lumo-trial-${Date.now()}`, conversation_id: boot.id });
const datapack_id = pack.datapack_id ?? pack.id ?? pack.datapack?.datapack_id;
if (!datapack_id) throw new Error('No datapack id: ' + JSON.stringify(pack).slice(0, 300));
async function shared(t) {
  const agent_id = `agent_${t.id.replace('-', '_')}`;
  const conversation_id = (await call('conversation_create', { agent_id, title: t.id, datapack_id })).id;
  const found = await call('context_search', { query: t.q, conversation_id, agent_id, datapack_id, limit: 2, force_source: 'memory' });
  const hits = found.results?.memory ?? [], usable = hits.filter(h => h.score >= CUTOFF);
  let input = 0, output = 0, source = 'handbook', r;
  if (usable.length) { r = await gemini(usable.map(h => '- ' + h.memory).join('\n'), t.q); input += r.input; output += r.output; source = 'memory'; }
  if (!r || /NOT_COVERED/.test(r.text)) {
    source = r ? 'memory, then handbook' : 'handbook';
    r = await gemini(handbook, t.q); input += r.input; output += r.output;
    if (!/NOT_COVERED/.test(r.text)) await call('memory_add', { text: `Ticket: ${t.q} Answer: ${r.text}`, conversation_id, agent_id, datapack_id });
  }
  rows.push({ arm: 'B', id: t.id, kind: t.kind, source, input, output, ok: good(t, r.text), topScore: hits[0]?.score, quality: found.match_quality, hint: found.agent_hint, answer: r.text });
}
const firsts = T.filter(t => t.kind === 'first'), later = T.filter(t => t.kind !== 'first');
try {
  const todo = (arm, list) => list.filter(t => !rows.some(r => r.arm === arm && r.id === t.id));
  await Promise.all([...todo('A', firsts).map(plain), ...todo('B', firsts).map(shared)]);  // first wave
  await Promise.all([...todo('A', later).map(plain), ...todo('B', later).map(shared)]);    // later tickets, new agents
} finally { save(); }
const order = t => T.findIndex(x => x.id === t.id);
for (const r of rows.sort((a, b) => a.arm.localeCompare(b.arm) || order(a) - order(b)))
  console.log(`${r.arm} ${r.id.padEnd(8)} ${r.kind.padEnd(11)} ok=${String(r.ok).padEnd(5)} in=${r.input} out=${r.output} ${r.source} ${r.topScore?.toFixed(2) ?? ''} ${r.quality ?? ''}\n    ${r.answer.replace(/\s+/g, ' ')}`);
for (const [name, f] of [['all', () => true], ['repeats', r => r.kind === 'repeat']]) {
  const sum = arm => rows.filter(r => r.arm === arm && f(r)).reduce((n, r) => n + r.input + r.output, 0);
  console.log(`${name}: A=${sum('A')} B=${sum('B')} saved=${(100 * (1 - sum('B') / sum('A'))).toFixed(0)}%`);
}
console.log('Gemini attempts this run:', calls);
