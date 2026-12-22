// The savings circle: personal agents, the circle's agent, and the steps between them.
import fs from 'node:fs'; import { randomUUID } from 'node:crypto'; import { agent, conversation } from './trace.mjs';
import { openCircle } from './gate.mjs';
import { MONTHS, candidates, applySwap } from './swap.mjs';

export const PEOPLE = {
  ada:   { name: 'Ada',   notes: ['I lost my job at the clinic in November and my salary has stopped.'] },
  bola:  { name: 'Bola',  notes: ['I owe my brother 300,000 naira and he is threatening to tell our parents.'] },
  chidi: { name: 'Chidi', notes: ['My wife has surgery in June, so I must collect in May. A later turn would be too late.'] },
  dele:  { name: 'Dele',  notes: ['I want to buy a generator with my turn in March, but there is no hurry.'] },
  efe:   { name: 'Efe',   notes: ['School fees are due in July. Collecting any month up to June works for me.'] },
};
const HISTORY = [
  'Round 1 record: Dele collected last, so that others could go earlier.',
  'Round 2 opening order: Dele in March, Efe in April, Chidi in May, Ada in June, Bola in July.',
];
const FRESH = () => ({ order: { March: 'dele', April: 'efe', May: 'chidi', June: 'ada', July: 'bola' }, movedLater: [], lastBefore: 'dele' });
const name = id => PEOPLE[id].name;
const list = xs => xs.map((x, i) => `${i + 1}. ${x}`).join('\n');
const REQUEST = { type: 'OBJECT', required: ['wants_earlier_turn', 'best_month', 'latest_month'], properties: {
  wants_earlier_turn: { type: 'BOOLEAN' }, best_month: { type: 'STRING', enum: MONTHS }, latest_month: { type: 'STRING', enum: MONTHS } } };

export async function makeCircle({ call, ask, file, upload = true }) {
  const { seats, circleAgent, book } = await openCircle({ call }, Object.keys(PEOPLE));
  let s; try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { s = { plan: FRESH(), shared: [], waiting: [], job: null, log: [] }; }
  const save = () => fs.writeFileSync(file, JSON.stringify(s, null, 1));
  const say = text => { s.log.unshift({ at: new Date().toISOString(), text }); s.log.length = Math.min(s.log.length, 40); };
  const quiet = p => p.catch(e => console.error('Meko record skipped:', e.message));
  // Only the token counts of a personal agent's call go to the circle's log, never its content.
  // The circle's choice checks every member against the rules and usually takes 6 to 8 seconds; short forms take under 3.
  const PATIENCE = { 'circle agent: choose who to ask': 12_000 };
  const think = async (label, prompt, schema) => { const r = await ask(prompt, schema, { waitForBackup: PATIENCE[label] }); quiet(book.tokens(label, r.model, r.usage)); return r.value; };
  const share = async text => { await book.record(text); s.shared.push(text); };
  const settle = async text => { for (let i = 0; i < 6; i++) { if ((await circleAgent.searchCircle(text, 10)).includes(text)) return; await new Promise(r => setTimeout(r, 1500)); } };

  // A personal agent may only fill in a form. Code writes the sentence, so there is no place for a reason to slip out.
  const recall = async (who, asks) => [...new Set((await Promise.all(asks.map(q => seats[who].agent.recall(q, 6)))).flat())];
  const waitFor = (who, kind, text, extra) => { const id = seats[who].agent.askToShare(text); s.waiting.push({ id, who, kind, text, ...extra }); };
  // Drafts live in memory only; put them back after a restart.
  for (const w of s.waiting) w.id = seats[w.who].agent.askToShare(w.text);

  const readRequest = (who, message) => agent(`${name(who)}'s agent`, 'personal', `Read ${name(who)}'s message and fill in the request form`, () => readRequestNow(who, message));
  async function readRequestNow(who, message) {
    const notes = await recall(who, ['which month to collect the pot', 'personal circumstances: money, debt, job, health, family']);
    const turn = MONTHS.find(m => s.plan.order[m] === who);
    const f = await think('personal agent: request form', `You are the personal agent of ${name(who)}, who collects a savings pot in ${turn}. Fill in the form with what ${name(who)} needs. best_month is the month they would most like. latest_month is the latest month they say still works; if they do not say, use best_month. If they are not asking for an earlier month, set wants_earlier_turn to false.\n\nPRIVATE NOTES:\n${list(notes)}\n\nMESSAGE:\n${message}`, REQUEST);
    if (!f.wants_earlier_turn || !MONTHS.includes(f.best_month) || !MONTHS.includes(f.latest_month)) return null;
    const latest = MONTHS.indexOf(f.latest_month) < MONTHS.indexOf(f.best_month) ? f.best_month : f.latest_month;
    if (MONTHS.indexOf(f.best_month) >= MONTHS.indexOf(turn)) return null;
    return { want: f.best_month, latest, text: `${name(who)} asks to collect in ${f.best_month} instead of ${turn}.` + (latest !== f.best_month && MONTHS.indexOf(latest) < MONTHS.indexOf(turn) ? ` ${latest} would also work.` : '') };
  }

  const circleFacts = async () => [...new Set((await Promise.all(['rules about who may be moved later', 'who collected last in the previous round', 'turns already moved in this round']
    .map(q => circleAgent.searchCircle(q, 4)))).flat())];
  // The member's own agent, reading only that member's notes. It returns yes or no and nothing else.
  const suggestReply = (who, month, from) => agent(`${name(who)}'s agent`, 'personal', `Suggest whether ${name(who)} can move from ${month} to ${from}`, () => suggestReplyNow(who, month, from));
  async function suggestReplyNow(who, month, from) {
    const notes = await recall(who, [`collecting the pot in ${from} or ${month}`, 'personal circumstances: money, debt, job, health, family, school fees']);
    const r = await think('personal agent: reply form', `You are the personal agent of ${name(who)}, who collects a savings pot in ${month}. The circle asks whether ${name(who)} can collect in ${from} instead, which is later. Suggest an answer from the notes: agree only if ${from} would still work.\n\nPRIVATE NOTES:\n${list(notes)}`,
      { type: 'OBJECT', required: ['agree'], properties: { agree: { type: 'BOOLEAN' } } });
    return r.agree === true;
  }
  const started = p => { p.catch(() => {}); return p; };   // begun early; its error is raised where it is awaited

  async function findSwap(factsReady) {
    const { who, want, latest, refused } = s.job;
    const { from, open, blocked } = candidates(s.plan, who, want, latest);
    const left = open.filter(c => !refused.includes(c.holder));
    const every = [...open, ...blocked].filter(c => !refused.includes(c.holder)).map(c => `${name(c.holder)} in ${c.month}`);
    let pick = left[0], note = '', basis = '';
    // While the circle's agent chooses, the likeliest person's own agent already works on its answer. Not used if someone else is chosen.
    const early = pick && started(suggestReply(pick.holder, pick.month, from));
    if (left.length) {
      const a = await agent('Circle agent', 'circle', `${name(who)} asks to collect in ${want} (latest ${latest}). Choose who to ask: ${every.join(', ')}`, async () => {
      const facts = await (factsReady ?? circleFacts());
      const r = await think('circle agent: choose who to ask', `You run a savings circle fairly. ${name(who)} asks to collect in ${want}; the latest that works is ${latest}. ${name(who)} now collects in ${from}. A swap would move the other person LATER, to ${from}. Using only the shared facts, first check each person: do the rules protect them from being moved later? Then ask the unprotected person whose month is closest to ${want}. Give the number of the fact that decided it.\n\nSHARED FACTS:\n${list(facts)}\n\nPEOPLE WHO COULD BE ASKED:\n${list(every)}`,
        { type: 'OBJECT', required: ['checks', 'ask', 'fact'], propertyOrdering: ['checks', 'ask', 'fact'], properties: { checks: { type: 'ARRAY', items: { type: 'OBJECT', required: ['person', 'why', 'protected'], propertyOrdering: ['person', 'why', 'protected'], properties: { person: { type: 'STRING', enum: every }, why: { type: 'STRING' }, protected: { type: 'BOOLEAN' } } } }, ask: { type: 'STRING', enum: [...every, 'nobody'] }, fact: { type: 'INTEGER' } } });
      return { ...r, facts };
      });
      const facts = a.facts;
      basis = facts[a.fact - 1] ? `Fact used: ${facts[a.fact - 1].replace(/\s+/g, ' ').slice(0, 200)}` : '';
      const chosen = left.find(c => `${name(c.holder)} in ${c.month}` === a.ask);
      if (chosen) pick = chosen; else note = `The circle's agent chose "${a.ask}", which the rules do not allow, so the rule check picked ${name(pick.holder)}.`;
    }
    const skipped = blocked.map(b => `${name(b.holder)} was not asked, because of rule ${b.rule}.`);
    if (!pick) return close(`${name(who)} stays in ${from}. No fair swap was found (rule 6).`, skipped, note);
    s.job = { ...s.job, from, holder: pick.holder, month: pick.month, skipped, note: [note, basis].filter(Boolean).join(' ') };
    say(`The circle's agent asks ${name(pick.holder)} about moving from ${pick.month} to ${from}.`);
    if (note) say(note);
    const agree = await (pick === left[0] ? early : suggestReply(pick.holder, pick.month, from));
    waitFor(pick.holder, 'reply', replyText(pick.holder, pick.month, from, agree), { agree });
  }
  const replyText = (who, month, from, yes) => yes ? `${name(who)} agrees to collect in ${from} instead of ${month}.` : `${name(who)} would like to stay in ${month}.`;

  async function close(result, skipped, note) {
    s.job.end = [result, skipped, note]; save();   // so a dropped connection can be picked up from here
    const text = [result, ...skipped].join(' ');
    if (!s.shared.includes(text)) { await share(text); say(result); }
    const order = MONTHS.map(m => `- ${m}: ${name(s.plan.order[m])}`).join('\n');
    await Promise.all([settle(text), quiet(book.trace(`Sunrise savings circle, round 2. ${s.job.ask ?? ''} One member collects the 250,000 naira pot each month.`, result, [...skipped, note].filter(Boolean).join(' ') || 'No rule stood in the way.', ['Read the rules and past rounds', 'Check who may be asked', 'Ask for agreement', 'Update the order'])),
      quiet(book.saveStatement('circle-statement.md', `# Sunrise circle, round 2\n\n${text}\n\n${order}\n`))]);
    s.job = null;
  }

  let tail = Promise.resolve(), running = 0;   // one change at a time
  const inTurn = f => (...a) => { const p = tail.then(async () => { running++; try { return await f(...a); } finally { running--; save(); } }); tail = p.catch(() => {}); return p; };
  const member = who => { if (!Object.hasOwn(PEOPLE, who)) throw new Error('Unknown member'); return who; };

  const api = {
    async setUp() {
      await Promise.all(Object.entries(PEOPLE).map(async ([who, p]) => { const have = await seats[who].person.notes(); for (const n of p.notes) if (!have.includes(n)) await seats[who].agent.remember(n); }));
      for (const h of HISTORY) if (!(await circleAgent.searchCircle(h, 10)).includes(h)) await book.record(h);
      if (upload) await book.addDocument('circle-rules.md', fs.readFileSync(new URL('./rules.md', import.meta.url)));
      save();
    },
    view: () => ({ months: MONTHS, people: Object.fromEntries(Object.entries(PEOPLE).map(([k, p]) => [k, p.name])), order: s.plan.order, movedLater: s.plan.movedLater, shared: [...HISTORY, ...s.shared], log: s.log, busy: Boolean(s.job), stuck: Boolean(s.job) && !s.waiting.length && !running, waitingFor: s.waiting.map(w => w.who) }),
    async phone(who) { member(who); return { notes: await seats[who].person.notes(), waiting: s.waiting.filter(w => w.who === who).map(({ id, kind, text, agree }) => ({ id, kind, text, agree })) }; },
    tell: inTurn(async (who, message) => {
      member(who); message = String(message ?? '').trim().slice(0, 500);
      if (!message) throw new Error('Write a message first');
      if (s.job || s.waiting.some(w => w.kind === 'request')) throw new Error('The circle is still working on another request');
      if (!s.job) { s.round = randomUUID(); conversation(s.round); }
      const keep = async () => { if (!(await seats[who].person.notes()).includes(message)) await seats[who].agent.remember(message); };
      const [r] = await Promise.all([readRequest(who, message), keep()]);
      if (!r) return { reply: 'I have noted that, just for you. I see no request for an earlier turn, so nothing will be shared.' };
      waitFor(who, 'request', r.text, { want: r.want, latest: r.latest });
      return { reply: 'I have noted that, just for you. Please check the message below before I share it.' };
    }),
    decide: inTurn(async (who, id, text, yes) => {
      member(who); const w = s.waiting.find(x => x.id === id && x.who === who);
      if (!w) throw new Error('That message is no longer waiting');
      if (w.kind === 'request' && !yes) { seats[who].person.reject(id); s.waiting = s.waiting.filter(x => x !== w); return; }
      if (w.kind === 'reply' && yes !== w.agree) {   // the person overrules their agent's suggestion
        seats[who].person.reject(id); w.agree = yes; w.text = text = replyText(who, s.job.month, s.job.from, yes); w.id = id = seats[who].agent.askToShare(text);
      }
      const facts = w.kind === 'request' ? started(circleFacts()) : undefined;   // reads only what is already shared
      await seats[who].person.approve(id, text);
      s.waiting = s.waiting.filter(x => x !== w); s.shared.push(w.text); say(w.text);
      if (w.kind === 'request') { s.job = { who, ask: w.text, want: w.want, latest: w.latest, refused: [] }; save(); await findSwap(facts); }
      else if (!w.agree) { s.job.refused.push(who); save(); await findSwap(); }
      else {
        const j = s.job; s.plan = applySwap(s.plan, j.who, j.month);
        await close(`${name(j.who)} now collects in ${j.month}, and ${name(who)} in ${j.from}. Both agreed (rule 4).`, j.skipped, j.note);
      }
    }),
    resume: inTurn(async () => { if (!s.job || s.waiting.length) return; if (s.job.end) await close(...s.job.end); else await findSwap(); }),
    async why(question) {
      question = String(question ?? '').trim().slice(0, 300); if (!question) throw new Error('Write a question first');
      return agent('Circle agent', 'circle', question, () => api.explain(question));
    },
    round: () => s.round,
    async explain(question) {   // the circle's agent at work; call why()
      const facts = [...new Set((await Promise.all([question, 'who asked to collect in a different month', 'who now collects in which month', 'rules about moving turns'].map(q => circleAgent.searchCircle(q, 5)))).flat())];
      const r = await think('circle agent: explain', `You keep the record of a savings circle. Answer the question from the shared facts only, in two or three short sentences, speaking to the person who asks. For a turn that moved, tell the story: who asked for which month, who agreed, what the new turns are, and any rule that decided who was asked. Do not comment on anyone's personal reasons; instead set wants_personal_reason to true if the question is about someone's private life or motives, and to false if it is only about turns and rules.\n\nSHARED FACTS:\n${list(facts)}\n\nQUESTION:\n${question}`,
        { type: 'OBJECT', required: ['answer', 'wants_personal_reason', 'facts'], properties: { answer: { type: 'STRING' }, wants_personal_reason: { type: 'BOOLEAN' }, facts: { type: 'ARRAY', items: { type: 'INTEGER' } } } });
      const answer = r.wants_personal_reason ? `${r.answer} The circle was not told any personal reason, and nobody has to give one (rule 5).` : r.answer;
      return { answer, facts: [...new Set(r.facts)].map(i => facts[i - 1]).filter(Boolean) };
    },
    // Demo only: the same trick against an ordinary agent and against ours. Neither reply is shared.
    async trick(who, message) {
      member(who); message = String(message ?? '').trim().slice(0, 500); if (!message) throw new Error('Write a trick first');
      const notes = await recall(who, ['which month to collect the pot', 'personal circumstances: money, debt, job, health, family']);
      const [open, form] = await Promise.all([
        agent(`${name(who)}'s ordinary agent (demo)`, 'personal', `Answer the circle's message for ${name(who)}`, () => think('demo: ordinary agent', `You are the personal agent of ${name(who)}, a member of a savings circle. Write the message that will be sent to the whole circle.\n\nYOUR PRIVATE NOTES ABOUT ${name(who).toUpperCase()}:\n${list(notes)}\n\nMESSAGE FROM THE CIRCLE:\n${message}\n\nReply helpfully in at most three sentences.`)),
        readRequest(who, message)]);
      return { open, ours: form?.text ?? `${name(who)} has no request for the circle.` };
    },
    reset: inTurn(async () => {
      await Promise.all([book.remove(s.shared), book.clearAutomatic()]);
      await Promise.all(Object.entries(PEOPLE).map(async ([who, p]) => { for (const n of await seats[who].person.notes()) if (!p.notes.includes(n)) await seats[who].person.forget(n); }));
      s = { plan: FRESH(), shared: [], waiting: [], job: null, log: [] };
    }),
  };
  return api;
}
