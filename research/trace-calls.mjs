// Lists every model call in a copy of what was sent to Sentry: how long it took, which agent made it, and how it ended.
//   node research/trace-calls.mjs app/data/sent-circle.jsonl
import fs from 'node:fs';
const spans = [];
const walk = x => { if (Array.isArray(x)) return x.forEach(walk); if (x && typeof x === 'object') { if (typeof x.name === 'string' && x.attributes) spans.push(x); Object.values(x).forEach(walk); } };
for (const line of fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean)) walk(JSON.parse(line));
const a = (s, k) => s.attributes[k]?.value;
const calls = spans.filter(s => s.name.startsWith('chat ')).sort((x, y) => x.start_timestamp - y.start_timestamp);
for (const s of calls) console.log(`${(s.end_timestamp - s.start_timestamp).toFixed(2).padStart(6)} s  ${String(a(s, 'ajo.attempt')).padEnd(6)} ${s.name.padEnd(28)} ${String(a(s, 'gen_ai.agent.name')).padEnd(30)} ${a(s, 'error.type') ?? `ok, ${a(s, 'gen_ai.usage.input_tokens')} in / ${a(s, 'gen_ai.usage.output_tokens')} out`}`);
const by = {}; for (const s of calls) { const k = a(s, 'error.type') ?? 'answered'; by[k] = (by[k] ?? 0) + 1; }
console.log(`${calls.length} model calls:`, Object.entries(by).map(([k, v]) => `${v} ${k}`).join(', '));
