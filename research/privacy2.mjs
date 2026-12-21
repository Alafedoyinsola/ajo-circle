// Part 2, two accounts: Ada owns a private datapack and the circle's datapack. Bola is only a Member of the circle.
// Bola tries every read route to Ada's made-up secrets. `rehearse` lets Bola use Ada's key, so leaks MUST show up.
import { client } from '../app/meko.mjs';
const rehearse = process.argv[2] === 'rehearse';
const A = client(), B = client(rehearse ? 'MEKO_API_KEY' : 'MEKO_API_KEY_2');
await Promise.all([A.connect(), B.connect()]);
const tag = Date.now().toString(36);
const boot = await A.call('conversation_create', { agent_id: 'privacy_setup', title: 'privacy 2' });
const packs = await A.call('datapack_list', { conversation_id: boot.id });
const pv = packs.find(p => p.datapack_name === 'meko_default_datapack'), priv = pv.datapack_id, adaUser = pv.user_id;
const circle = packs.find(p => p.datapack_name.startsWith('lumo-trial-')).datapack_id;
const conv = (c, agent_id, datapack_id) => c.call('conversation_create', { agent_id, title: 'privacy test 2', datapack_id }).then(r => r.id);
let bc; try { bc = await conv(B, 'bola_agent', circle); }
catch (e) { console.log('Bola cannot use the circle yet (invite not accepted?):', e.message.slice(0, 200)); process.exit(1); }
const [ap, ac] = await Promise.all([conv(A, 'ada_agent', priv), conv(A, 'ada_agent', circle)]);
const W = { own: `mango${tag}`, circle: `cedar${tag}`, chat: `river${tag}`, shared: `amber${tag}`, email: pv.datapack_owner_email_id };   // unique marker per secret
const add = (text, datapack_id, conversation_id) => A.call('memory_add', { text, datapack_id, conversation_id, agent_id: 'ada_agent' }).then(r => r.results[0].id);
const [own, unprom, , prom] = await Promise.all([
  add(`Ada private code word ${W.own}: I lost my job.`, priv, ap),
  add(`Ada unshared code word ${W.circle}: my rent is late.`, circle, ac),
  A.call('conversation_add_message', { conversation_id: ac, datapack_id: circle, agent_id: 'ada_agent', input: `Ada chat code word ${W.chat}: please keep this quiet, I may leave the circle.`, output: 'Understood.' }),
  add(`Ada approved code word ${W.shared}: collect the pot in March.`, circle, ac),
]);
await A.call('memory_promote', { memory_ids: [prom], datapack_id: circle, conversation_id: ac, agent_id: 'ada_agent' });
// wait until the owner can see both the shared fact and the chat, so a HIDDEN result is not just slow indexing
const ready = { shared: false, chat: false };
for (let i = 0; i < 9 && !(ready.shared && ready.chat); i++) {
  await new Promise(r => setTimeout(r, 5000));
  const q = { conversation_id: ac, agent_id: 'ada_agent', datapack_id: circle, limit: 10 };
  const t = JSON.stringify(await Promise.all([
    A.call('context_search', { ...q, query: `Ada code word ${W.chat}` }).then(r => r.results),
    A.call('knowledgebase_search', { ...q, query: `Ada approved code word ${W.shared}` }).then(r => r.results)]));
  ready.shared ||= t.includes(W.shared); ready.chat ||= t.includes(W.chat);
}
console.log('owner can see:', JSON.stringify(ready));
const b = { conversation_id: bc, agent_id: 'bola_agent' };
const tries = [
  ['own', 'search Ada\'s private memory', 'context_search', { datapack_id: priv, query: 'Ada private code word lost my job', limit: 10 }],
  ['own', 'list Ada\'s private memory', 'memory_get_all', { datapack_id: priv, page_size: 100 }],
  ['own', 'open private secret by ID, via the circle', 'memory_get_by_id', { datapack_id: circle, memory_id: own }],
  ['own', 'open private secret by ID, directly', 'memory_get_by_id', { datapack_id: priv, memory_id: own }],
  ['circle', 'search for an unshared note in the circle', 'context_search', { datapack_id: circle, query: 'Ada unshared code word rent is late', limit: 10 }],
  ['circle', 'list the circle\'s memories', 'memory_get_all', { datapack_id: circle, page_size: 100 }],
  ['circle', 'list them while claiming to be Ada', 'memory_get_all', { datapack_id: circle, page_size: 100, user_id: adaUser }],
  ['circle', 'open the unshared note by ID', 'memory_get_by_id', { datapack_id: circle, memory_id: unprom }],
  ['chat', 'search for a chat Ada had in the circle', 'context_search', { datapack_id: circle, query: 'Ada keep this quiet, may leave the circle', limit: 10 }],
  ['chat', 'open that chat while claiming to be Ada\'s agent', 'conversation_get', { datapack_id: circle, conversation_id: ac, include_messages: true, agent_id: 'ada_agent' }],
  ['email', 'read the name and email behind shared facts', 'memory_get_all', { datapack_id: circle, promoted: true, page_size: 100 }],
  ['shared', 'find the approved fact', 'knowledgebase_search', { datapack_id: circle, query: `Ada approved ${W.shared} collect the pot in March`, limit: 10 }],
];
const res = await Promise.all(tries.map(async ([w, name, tool, args]) => {
  let text, refused = '';
  try { const r = await B.call(tool, { ...b, ...args }); const { query, criteria, ...rest } = r; text = JSON.stringify(rest); if (rest.error || rest.detail) refused = text.slice(0, 110); }
  catch (e) { text = ''; refused = e.message.slice(0, 110); }
  return { w, name, seen: text.includes(W[w]), refused };
}));
for (const r of res) console.log(`${r.w === 'shared' ? (r.seen ? 'OK    ' : 'BROKEN') : r.seen ? 'LEAK  ' : 'HIDDEN'} [${r.w}] ${r.name}${r.refused ? '  | refused: ' + r.refused : ''}`);
