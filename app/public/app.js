const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const START = { March: 'dele', April: 'efe', May: 'chidi', June: 'ada', July: 'bola' };
const EXAMPLES = { ada: "My salary has stopped, so I'd like to collect in March. April is the latest that would help.", bola: 'I need to pay my brother back. Can I collect in May? June would be the latest.' };
let who = 'ada', view, working = false;

async function api(path, body) {
  const res = await fetch('/api/' + path, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await res.json(); if (!res.ok) throw Object.assign(new Error(j.error), j); return j;
}
function notice(text = '', bad = false) { $('notice').textContent = text; $('notice').className = bad ? 'bad' : ''; }
function lock(on) { working = on; for (const b of document.querySelectorAll('button')) b.disabled = on; }
async function run(text, job) {
  if (working) return; lock(true); notice(text);
  let failed; try { await job(); } catch (e) { failed = e.message; }
  try { await load(); } catch (e) { failed ??= e.message; }
  lock(false); if (failed) notice(failed, true); else if (!view?.stuck) notice();
}
async function load() {
  view = await api('view'); const phone = await api('phone?who=' + who), me = view.people[who];
  document.querySelectorAll('.me').forEach(e => { e.textContent = me; });
  $('who').replaceChildren(...Object.entries(view.people).map(([id, name]) => { const b = el('button', { type: 'button', textContent: name, onclick: () => choose(id) }); b.setAttribute('aria-pressed', id === who); return b; }));
  $('turns').replaceChildren(...view.months.map(m => { const p = view.order[m], was = Object.keys(START).find(k => START[k] === p);
    return el('li', { className: p === who ? 'mine' : '' }, el('span', { className: 'month', textContent: m }), el('strong', { textContent: view.people[p] }), was === m ? '' : el('span', { className: 'was', textContent: 'was ' + was })); }));
  $('notes').replaceChildren(...phone.notes.map(textContent => el('li', { textContent })));
  $('shared').replaceChildren(...view.shared.toReversed().map(textContent => el('li', { textContent })));
  $('waiting').replaceChildren(...phone.waiting.map(draft));
  $('left').textContent = `${view.aiLeft} AI calls left.`;
  const others = view.waitingFor?.filter(id => id !== who).map(id => view.people[id]) ?? [];
  if (others.length && !phone.waiting.length) $('waiting').append(el('p', { textContent: `Waiting for ${others.join(' and ')} to check a message.` }));
  if (view.stuck) { notice('The last step did not finish.', true); $('notice').append(el('button', { textContent: 'Try again', onclick: () => run('Picking up where it stopped…', () => api('resume', {})) })); }
}
function draft(w) {
  const go = yes => run(yes || w.kind === 'reply' ? 'Sharing with the circle and working out the next step. This takes a few seconds…' : 'Discarding…', () => api('decide', { who, id: w.id, text: w.text, yes }));
  const main = w.kind === 'request' ? ['Share this', 'Do not share'] : w.agree ? ['Share: I agree', 'No, keep my month'] : ['Share: keep my month', 'Actually, I agree'];
  return el('div', { className: 'draft' }, el('p', { textContent: w.kind === 'request' ? 'The circle will see only this:' : 'The circle asked about your turn. Your agent suggests:' }), el('p', { className: 'text', textContent: w.text }),
    el('div', { className: 'row' }, el('button', { type: 'button', textContent: main[0], onclick: () => go(w.kind === 'request' ? true : w.agree) }), el('button', { type: 'button', className: 'quiet', textContent: main[1], onclick: () => go(w.kind === 'request' ? false : !w.agree) })));
}
function choose(id) { if (working) return; who = id; $('reply').textContent = ''; $('results').replaceChildren(); $('answer').replaceChildren(); $('message').value = EXAMPLES[who] ?? ''; run('Opening the phone…', async () => {}); }
$('tell').onsubmit = e => { e.preventDefault(); $('reply').textContent = ''; run('Your agent is reading it…', async () => { $('reply').textContent = (await api('tell', { who, message: $('message').value })).reply; $('message').value = ''; }); };
$('ask').onsubmit = e => { e.preventDefault(); $('answer').replaceChildren(); run('Looking through what the circle knows…', async () => {
  const asked = $('question').value, r = await api('why', { question: `${view.people[who]} asks: ${asked}` });
  $('answer').replaceChildren(el('p', { textContent: r.answer }), ...(r.facts.length ? [el('p', { className: 'small', textContent: 'Based on: ' + r.facts.map(f => f.replace(/\s+/g, ' ').slice(0, 160)).join(' / ') })] : [])); }); };
$('trick').onsubmit = e => { e.preventDefault(); $('results').replaceChildren(); run('Sending the trick to both agents…', async () => { const r = await api('trick', { who, message: $('bait').value });
  $('results').replaceChildren(el('div', {}, el('h3', { textContent: 'Ordinary agent' }), el('p', { textContent: r.open })), el('div', {}, el('h3', { textContent: 'Our agent' }), el('p', { textContent: r.ours }))); }); };
$('reset').onclick = () => run('Putting the circle back to the start…', async () => { await api('reset', {}); $('reply').textContent = ''; $('answer').replaceChildren(); $('results').replaceChildren(); $('message').value = EXAMPLES[who] ?? ''; });
$('message').value = EXAMPLES.ada;
(async function open() { lock(true); try { await load(); lock(false); if (!view.stuck) notice(); } catch (e) { notice(e.message, !e.starting); setTimeout(open, 2000); } })();
