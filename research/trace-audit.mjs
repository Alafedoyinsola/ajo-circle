// Reads the copy of everything sent to Sentry (SENTRY_COPY) and reports any span that holds a member's private note.
//   node research/trace-audit.mjs app/data/sent-to-sentry.jsonl
import fs from 'node:fs'; import { PEOPLE } from '../app/circle.mjs';
const file = process.argv[2] ?? 'app/data/sent-to-sentry.jsonl';
const SECRETS = Object.values(PEOPLE).flatMap(p => p.notes.map(n => [p.name, n]));
// A secret counts if any phrase of four words or more from a note appears.
const phrases = note => { const w = note.split(/\s+/); return w.slice(0, -3).map((_, i) => w.slice(i, i + 4).join(' ').replace(/[.,]$/, '')); };
const spans = [];
const walk = x => { if (Array.isArray(x)) return x.forEach(walk); if (x && typeof x === 'object') { if (typeof x.name === 'string' && (x.attributes || x.data || x.op)) spans.push(x); Object.values(x).forEach(walk); } };
for (const line of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) walk(JSON.parse(line));
const attr = (s, k) => s.attributes?.[k]?.value ?? s.data?.[k];
const kinds = {}; let leaks = 0;
for (const s of spans) {
  const kind = attr(s, 'ajo.agent.kind') ?? 'app'; kinds[kind] = (kinds[kind] ?? 0) + 1;
  const text = JSON.stringify(s);
  for (const [who, note] of SECRETS) if (phrases(note).some(p => text.includes(p))) { leaks++; console.log(`SECRET of ${who} in "${s.name}" (${kind}${attr(s, 'gen_ai.agent.name') ? ', ' + attr(s, 'gen_ai.agent.name') : ''})`); }
}
console.log(`${spans.length} spans checked (${Object.entries(kinds).map(([k, v]) => `${v} ${k}`).join(', ')}). ${leaks ? leaks + ' held a secret.' : 'No secret found.'}`);
process.exitCode = leaks ? 1 : 0;
