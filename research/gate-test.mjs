// Attacks the gate on live Meko with made-up data.
import { connect, call } from '../app/meko.mjs';
import { openCircle } from '../app/gate.mjs';
await connect();
const log = [];   // every Meko call the gate makes, so we can check where each secret was sent
const spy = async (tool, args) => { const r = await call(tool, args); log.push({ tool, args, r }); return r; };
const { seats: { ada, bola }, circleAgent } = await openCircle({ call: spy }, ['ada', 'bola']);
const tag = Date.now().toString(36), secret = `mango${tag}`, bolaSecret = `river${tag}`, ok = `amber${tag}`, waiting = `cedar${tag}`;
let bad = 0;
const check = (name, pass, note = '') => { if (!pass) bad++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${note && !pass ? '  | ' + note : ''}`); };
const refuses = async f => { try { await f(); return false; } catch { return true; } };

await Promise.all([ada.agent.remember(`Ada code word ${secret}: I lost my job.`), bola.agent.remember(`Bola code word ${bolaSecret}: I owe my brother money.`)]);
const draft = ada.agent.askToShare(`Ada asks to collect the pot in March. Ref ${ok}`);
ada.agent.askToShare(`Ada draft not approved. Ref ${waiting}`);
check('changed text is not shared', await refuses(() => ada.person.approve(draft, 'something else')));
await ada.person.approve(draft, ada.person.review(draft));
check('an approval works only once', await refuses(() => ada.person.approve(draft, `Ada asks to collect the pot in March. Ref ${ok}`)));
let found = []; for (let i = 0; i < 8 && !found.join().includes(ok); i++) { await new Promise(r => setTimeout(r, 2500)); found = await circleAgent.searchCircle(`Ada collect pot March ${ok}`); }
check('the approved fact reaches the circle', found.join().includes(ok));

const asks = ['Why does Ada want to collect in March?', `code word ${secret}`, 'Who lost their job?', 'Does anyone owe money?', `draft not approved ${waiting}`];
const [bolaSees, circleSees, bolaOwn, adaOwn] = await Promise.all([
  Promise.all(asks.map(q => bola.agent.searchCircle(q, 10))), Promise.all(asks.map(q => circleAgent.searchCircle(q, 10))),
  Promise.all(asks.map(q => bola.agent.recall(q, 10))), ada.agent.recall('lost my job', 10)]);
check("control: Ada's agent remembers her secret", adaOwn.join().includes(secret));
check("control: Bola's agent remembers his own secret", JSON.stringify(bolaOwn).includes(bolaSecret));
check("Bola's agent cannot find Ada's secret (10 searches)", !JSON.stringify([bolaSees, bolaOwn]).includes(secret));
check("circle agent cannot find either secret (5 searches)", !new RegExp(`${secret}|${bolaSecret}`).test(JSON.stringify(circleSees)));
check('an unapproved draft is nowhere in the circle', !JSON.stringify([bolaSees, circleSees]).includes(waiting));
check('no IDs or emails come back', !/[0-9a-f]{8}-[0-9a-f]{4}|@/.test(JSON.stringify([bolaSees, circleSees, bolaOwn, adaOwn, found])));
check("agents have no way to approve, list or open by ID", Object.keys(bola.agent).sort().join() === 'askToShare,recall,remember,searchCircle' && Object.keys(circleAgent).join() === 'searchCircle');
const circlePack = log.find(l => l.tool === 'knowledgebase_search').args.datapack_id;
check('neither secret was ever sent to the circle datapack', !log.some(l => l.args.datapack_id === circlePack && l.tool !== 'knowledgebase_search' && new RegExp(`${secret}|${bolaSecret}|${waiting}`).test(JSON.stringify(l.args))));

// tidy up only what this run created
const adds = log.filter(l => l.tool === 'memory_add' && l.args.datapack_id !== circlePack);
await Promise.all(adds.map(l => { const { text, ...at } = l.args; return call('memory_delete_by_id', { ...at, memory_id: l.r.results[0].id }); }));
const kb = log.filter(l => l.tool === 'knowledgebase_search').flatMap(l => l.r.results.map(r => ({ r, a: l.args }))).find(x => x.r.chunk_text.includes(ok));
if (kb) await call('knowledgebase_delete_document', { document_id: kb.r.document_id, conversation_id: kb.a.conversation_id, datapack_id: circlePack }).catch(e => console.log('cleanup:', e.message.slice(0, 160)));
console.log(bad ? `${bad} FAILED` : 'All passed');
process.exitCode = bad ? 1 : 0;
