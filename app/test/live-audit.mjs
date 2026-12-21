// Reads back what Meko holds for the shared circle and looks for members' private notes. Uses no AI calls.
import { connect, call, listTools } from '../meko.mjs';
const SECRET = /clinic|lost (my|her) job|salary|brother|300,000|surgery|wife|generator|school fees/i;
await connect();
const b = await call('conversation_create', { agent_id: 'ajo_setup', title: 'audit' });
const pack = (await call('datapack_list', { conversation_id: b.id, limit: 100 })).find(p => p.datapack_name === 'ajo-circle').datapack_id;
const at = { agent_id: 'circle_agent', datapack_id: pack, conversation_id: (await call('conversation_create', { agent_id: 'circle_agent', title: 'audit', datapack_id: pack })).id };
const names = (await listTools()).map(t => t.name);
const look = async (label, tool, args) => {
  if (!names.includes(tool)) return console.log(`SKIP  ${label}: no ${tool}`);
  try { const raw = JSON.stringify(await call(tool, args)); console.log(`${SECRET.test(raw) ? 'LEAK' : 'clean'}  ${label} (${raw.length} characters read)`, SECRET.exec(raw)?.[0] ?? ''); if (SECRET.test(raw)) process.exitCode = 1; }
  catch (e) { console.log(`ERROR ${label}: ${e.message.slice(0, 160)}`); process.exitCode = 1; }
};
await Promise.all([
  look('memories', 'memory_get_all', { ...at, page_size: 100 }),
  ...['why did a member need money', 'job, health, debt or family', 'turn changes'].map(query => look(`shared facts: ${query}`, 'knowledgebase_search', { ...at, query, limit: 10 })),
]);
const talks = await call('conversation_list', { ...at, limit: 100 });
const rows = Array.isArray(talks) ? talks : talks.conversations ?? talks.results ?? [];
const raw = JSON.stringify(rows);
console.log(`${SECRET.test(raw) ? 'LEAK' : 'clean'}  ${rows.length} conversations, first messages only`);
if (SECRET.test(raw)) process.exitCode = 1;
console.log('Not checked here: full messages and saved statements, which Meko does not list. circle.test.mjs checks everything the app sends to the circle.');
