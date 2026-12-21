// Times one full swap on live Meko and Gemini, call by call. Uses about 3 AI calls from the app's own limit. Stop the app first.
import fs from 'node:fs';
import { client } from '../app/meko.mjs'; import { makeAsk } from '../app/ai.mjs'; import { makeCircle } from '../app/circle.mjs';
const data = new URL('../app/data/', import.meta.url), file = new URL('timing-state.json', data);
const { ask, left } = makeAsk({ file: new URL('ai-calls.json', data), cap: Number(process.env.AI_CALL_LIMIT ?? 50) });
const meko = client(); await meko.connect();
let t0 = Date.now(), log = [];
const timed = (label, f) => async (...a) => { const s = Date.now(); try { return await f(...a); } finally { log.push([s - t0, Date.now() - s, label(a)]); } };
const c = await makeCircle({ call: timed(a => a[0], meko.call), ask: timed(a => 'GEMINI ' + a[0].slice(0, 44), ask), file, upload: false });
await c.setUp();
const step = async (name, f) => { t0 = Date.now(); log = []; await f(); const total = Date.now() - t0; console.log(`\n${name}: ${(total / 1000).toFixed(1)}s`); for (const [s, d, l] of log.sort((a, b) => a[0] - b[0])) console.log(`  ${String(s).padStart(6)} +${String(d).padStart(5)}  ${l}`); };
const act = async who => { const w = (await c.phone(who)).waiting[0]; await step(`${who} shares "${w.text}"`, () => c.decide(who, w.id, w.text, true)); };
try {
  await step('Ada tells her agent', () => c.tell('ada', "My salary has stopped, so I'd like to collect in March. April is the latest that would help."));
  await act('ada'); await act('efe');
} finally { await new Promise(r => setTimeout(r, 3000)); await c.reset(); fs.rmSync(file, { force: true }); console.log('\nAI calls left', left()); }
