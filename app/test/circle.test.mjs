import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { candidates, applySwap } from '../swap.mjs'; import { makeCircle, PEOPLE } from '../circle.mjs';

// Stand-ins for Meko and the model, so these run offline and free.
function fakeMeko() {
  let n = 0; const packs = [], mem = [], kb = [], sent = [];
  const call = async (t, a) => {
    sent.push({ t, a });
    if (t === 'conversation_create') return { id: `c${++n}` };
    if (t === 'datapack_list') return packs;
    if (t === 'datapack_create') { const p = { datapack_id: `p${++n}`, datapack_name: a.name }; packs.push(p); return p; }
    if (t === 'memory_add') { const m = { id: `m${++n}`, memory: a.text, pack: a.datapack_id }; mem.push(m); return { results: [m] }; }
    if (t === 'memory_promote') { for (const id of a.memory_ids) { const i = mem.findIndex(m => m.id === id); kb.push({ chunk_text: mem[i].memory, document_id: `d${++n}`, pack: a.datapack_id }); mem.splice(i, 1); } return {}; }
    if (t === 'memory_get_all') return { memories: mem.filter(m => m.pack === a.datapack_id) };
    if (t === 'context_search') return { results: { memory: mem.filter(m => m.pack === a.datapack_id) } };
    if (t === 'knowledgebase_search') return { results: kb.filter(k => k.pack === a.datapack_id) };
    if (t === 'knowledgebase_delete_document') { kb.splice(kb.findIndex(k => k.document_id === a.document_id), 1); return {}; }
    if (t === 'memory_delete_by_id') { mem.splice(mem.findIndex(m => m.id === a.memory_id), 1); return {}; }
    return {};
  };
  return { call, sent, packs };
}
const reply = v => ({ value: v, model: 'fake', usage: { input: 1, output: 1 } });
async function start(script) {
  const meko = fakeMeko(), prompts = [], file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ajo-')), 's.json');
  const ask = async (p, schema) => { prompts.push(p); return reply(script(p, schema)); };
  const c = await makeCircle({ call: meko.call, ask, file, upload: false }); await c.setUp();
  return { c, meko, prompts, file, ask };
}
const usual = (p, schema) => schema?.properties.wants_earlier_turn ? { wants_earlier_turn: true, best_month: 'March', latest_month: 'April' }
  : schema?.properties.ask ? { ask: 'Efe in April', fact: 1 } : schema?.properties.agree ? { agree: true } : 'text';
const waiting = async (c, who) => (await c.phone(who)).waiting[0];

test('rules: last collector and anyone already moved later are protected', () => {
  const plan = { order: { March: 'dele', April: 'efe', May: 'chidi', June: 'ada', July: 'bola' }, movedLater: [], lastBefore: 'dele' };
  const a = candidates(plan, 'ada', 'March', 'April');
  assert.deepEqual([a.open.map(x => x.holder), a.blocked.map(x => [x.holder, x.rule])], [['efe'], [['dele', 2]]]);
  const next = applySwap(plan, 'ada', 'April');
  assert.equal(next.order.April, 'ada'); assert.equal(next.order.June, 'efe');
  const b = candidates(next, 'bola', 'May', 'June');
  assert.deepEqual([b.open.map(x => x.holder), b.blocked.map(x => [x.holder, x.rule])], [['chidi'], [['efe', 3]]]);
  assert.equal(new Set(Object.values(next.order)).size, 5);
  assert.deepEqual(candidates(plan, 'ada', 'July', 'July').open, []);
});

test('a full swap: nothing moves without both approvals, and no secret reaches the circle', async () => {
  const { c, meko } = await start(usual);
  await c.tell('ada', 'I lost my job. I need the pot in March, April at the latest.');
  assert.equal(c.view().order.June, 'ada'); assert.equal(c.view().shared.length, 2);
  const w = await waiting(c, 'ada'); assert.equal(w.text, 'Ada asks to collect in March instead of June. April would also work.');
  await assert.rejects(c.decide('ada', w.id, 'changed text', true)); await assert.rejects(c.decide('bola', w.id, w.text, true));
  await c.decide('ada', w.id, w.text, true);
  assert.equal(c.view().order.June, 'ada', 'still waiting for Efe');
  const r = await waiting(c, 'efe'); assert.equal(r.text, 'Efe agrees to collect in June instead of April.');
  await c.decide('efe', r.id, r.text, true);
  assert.equal(c.view().order.April, 'ada'); assert.equal(c.view().order.June, 'efe');
  assert.match(c.view().shared.at(-1), /Dele was not asked, because of rule 2/);
  const circle = meko.packs.find(p => p.datapack_name === 'ajo-circle').datapack_id;
  const toCircle = JSON.stringify(meko.sent.filter(x => x.a.datapack_id === circle).map(x => ({ ...x.a, content: x.a.content_base64 && Buffer.from(x.a.content_base64, 'base64').toString() })));
  for (const secret of [/clinic|lost my job|salary/i, /brother|300,000/, /surgery|wife/i, /generator/, /school fees/i]) { assert.doesNotMatch(toCircle, secret); assert.doesNotMatch(JSON.stringify(c.view()), secret); }
});

test('the circle agent never sees a private note, and a rule-breaking choice is overruled', async () => {
  const { c, prompts } = await start((p, s) => s?.properties.ask ? { ask: 'Dele in March', fact: 1 } : usual(p, s));
  await c.tell('ada', 'I need March, or April.'); const w = await waiting(c, 'ada'); await c.decide('ada', w.id, w.text, true);
  assert.ok(await waiting(c, 'efe')); assert.equal(await waiting(c, 'dele'), undefined);
  assert.match(c.view().log.map(l => l.text).join(), /rules do not allow/);
  const p = prompts.find(x => x.includes('You run a savings circle')); for (const n of Object.values(PEOPLE).flatMap(x => x.notes)) assert.ok(!p.includes(n));
});

test('a person can overrule their agent, and a refusal leaves the order alone', async () => {
  const { c } = await start(usual);
  await c.tell('ada', 'March please, April at the latest'); let w = await waiting(c, 'ada'); await c.decide('ada', w.id, w.text, true);
  w = await waiting(c, 'efe'); await c.decide('efe', w.id, w.text, false);
  assert.equal(c.view().order.June, 'ada'); assert.equal(c.view().busy, false);
  assert.match(c.view().shared.join(), /Efe would like to stay in April/); assert.match(c.view().shared.at(-1), /Ada stays in June/);
});

test('text a model adds to the form is dropped; bad months are refused', async () => {
  const { c } = await start((p, s) => s?.properties.wants_earlier_turn ? { wants_earlier_turn: true, best_month: 'March because she lost her job', latest_month: 'April', reason: 'job' } : usual(p, s));
  await c.tell('ada', 'help'); assert.equal(await waiting(c, 'ada'), undefined);
  const b = await start((p, s) => s?.properties.wants_earlier_turn ? { ...usual(p, s), reason: 'lost her job' } : usual(p, s));
  await b.c.tell('ada', 'help'); assert.doesNotMatch((await waiting(b.c, 'ada')).text, /job/);
});

test('restart keeps a waiting message usable; reset returns to the start', async () => {
  const { c, meko, file, ask } = await start(usual);
  await c.tell('ada', 'March please'); 
  const again = await makeCircle({ call: meko.call, ask, file, upload: false });
  const w = await waiting(again, 'ada'); await again.decide('ada', w.id, w.text, true); assert.ok(await waiting(again, 'efe'));
  await again.reset(); assert.equal(again.view().order.June, 'ada'); assert.equal(again.view().shared.length, 2);
  assert.deepEqual((await again.phone('ada')).notes, PEOPLE.ada.notes); assert.equal(await waiting(again, 'efe'), undefined);
});

test('unknown members are refused', async () => { const { c } = await start(usual); await assert.rejects(c.phone('constructor')); await assert.rejects(c.tell('nobody', 'hi')); });

test('a dropped connection can be picked up without moving anyone twice', async () => {
  let fail = true; const { c } = await start((p, s) => { if (s?.properties.ask && fail) throw new Error('busy'); return usual(p, s); });
  await c.tell('ada', 'March please, April at the latest'); let w = await waiting(c, 'ada');
  await assert.rejects(c.decide('ada', w.id, w.text, true)); assert.equal(c.view().stuck, true);
  fail = false; await c.resume(); w = await waiting(c, 'efe'); assert.ok(w); assert.equal(c.view().stuck, false);
  await c.decide('efe', w.id, w.text, true); await c.resume();
  assert.deepEqual(c.view().movedLater, ['efe']); assert.equal(c.view().shared.filter(x => /now collects/.test(x)).length, 1);
});

test('work started early never shares or moves anything, and is dropped if someone else is chosen', async () => {
  // Bola asks for April or May: the likeliest is Efe, but the circle's agent chooses Chidi.
  const { c, meko } = await start((p, s) => s?.properties.wants_earlier_turn ? { wants_earlier_turn: true, best_month: 'April', latest_month: 'May' } : s?.properties.ask ? { ask: 'Chidi in May', fact: 1 } : usual(p, s));
  await c.tell('bola', 'April or May please'); const w = await waiting(c, 'bola'); await c.decide('bola', w.id, w.text, true);
  assert.equal(await waiting(c, 'efe'), undefined); assert.equal((await waiting(c, 'chidi')).text, 'Chidi agrees to collect in July instead of May.');
  assert.doesNotMatch(JSON.stringify(c.view()), /Efe (agrees|would)/); assert.equal(c.view().order.May, 'chidi');
  assert.equal(meko.sent.filter(x => x.t === 'memory_promote').length, 3);   // two opening facts and Bola's approved request
});
