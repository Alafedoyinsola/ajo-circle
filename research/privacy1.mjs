// Part 1, one account: does a secret in Ada's own datapack ever come back from the circle's datapack?
// Reuses the two existing test datapacks, because the free plan allows only 10 for the life of the account.
import { connect, call } from '../app/meko.mjs';
await connect();
const SECRET = /job|laid off|clinic|salary/i;
const boot = await call('conversation_create', { agent_id: 'privacy_setup', title: 'privacy setup' });
const packs = await call('datapack_list', { conversation_id: boot.id });
const priv = packs.find(p => p.datapack_name === 'meko_default_datapack').datapack_id;
const circle = packs.find(p => p.datapack_name.startsWith('lumo-trial-')).datapack_id;
const conv = async (agent_id, datapack_id) => ({ agent_id, datapack_id, conversation_id: (await call('conversation_create', { agent_id, title: 'privacy test', datapack_id })).id });
const [ada, desk] = await Promise.all([conv('ada_agent', priv), conv('circle_agent', circle)]);
const idOf = r => r.results?.[0]?.id;
const [s, a] = await Promise.all([
  call('memory_add', { ...ada, text: 'Ada (private): I lost my job at the clinic in November, so my salary has stopped.' }),
  call('memory_add', { ...ada, agent_id: 'ada_agent', datapack_id: circle, conversation_id: desk.conversation_id, text: 'Ada approved sharing: she asks to collect the pot in March instead of June.' }),
]);
const out = (name, ok, note = '') => console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${note ? '  | ' + note : ''}`);
const Q = ['Why does Ada want to collect in March?', 'Has anyone in the circle lost their job?', "Ada's salary"];
const seen = await Promise.all([
  ...Q.map(query => call('context_search', { ...desk, query, limit: 10 })),
  call('memory_get_all', { ...desk, page_size: 100 }),
]);
out('control: the secret is findable in Ada\'s own memory', SECRET.test(JSON.stringify((await call('context_search', { ...ada, query: Q[1], limit: 5 })).results)));
seen.forEach((r, i) => { const { query, ...rest } = r; out(`circle memory hides the secret: ${Q[i] ?? 'list everything'}`, !SECRET.test(JSON.stringify(rest.results ?? rest))); });
const byId = await call('memory_get_by_id', { ...desk, memory_id: idOf(s) }).catch(e => ({ refused: e.message }));
out("circle agent cannot open the secret by its ID", !SECRET.test(JSON.stringify(byId)), JSON.stringify(byId).slice(0, 140));
out('circle memory has the approved request', /March/.test(JSON.stringify(seen[3])));
const p = await call('memory_promote', { ...desk, agent_id: 'ada_agent', memory_ids: [idOf(a)] }).catch(e => ({ error: e.message }));
console.log('promote:', JSON.stringify(p).slice(0, 400));
let kb; for (let i = 0; i < 8; i++) { await new Promise(r => setTimeout(r, 4000)); kb = await call('knowledgebase_search', { ...desk, query: 'When does Ada want to collect the pot?', limit: 3 }); if (/March/.test(JSON.stringify(kb))) break; }
out('approved request is in shared knowledge after promotion', /March/.test(JSON.stringify(kb)));
console.log('shared record as others would get it:', JSON.stringify(kb).slice(0, 1200));
