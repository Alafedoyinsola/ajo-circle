import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { makeAsk } from '../ai.mjs';
const good = text => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) });
const busy = { ok: false, status: 503 }, wait = ms => new Promise(r => setTimeout(r, ms));
function set(replies, cap = 10) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ai-')), 'n.json'); let n = 0; const signals = [];
  return { ...makeAsk({ file, cap, slowMs: 60, backoffMs: 5, fetcher: async (url, o) => { signals.push(o.signal); return replies[n++](url); } }), tries: () => n, signals, file };
}
test('a quick answer uses one try, and no late second try is sent', async () => { const a = set([() => good('hi')]); assert.equal((await a.ask('x')).value, 'hi'); await wait(120); assert.equal(a.tries(), 1); });
test('a refusal moves to the other model at once', async () => { const a = set([() => busy, () => good('b')]); const t = Date.now(); const r = await a.ask('x'); assert.equal(r.value, 'b'); assert.match(r.model, /3\.1/); assert.ok(Date.now() - t < 55); });
test('a slow answer is raced, the first good one wins and the other is cancelled', async () => { const a = set([async () => { await wait(400); return good('late'); }, () => good('fast')]); assert.equal((await a.ask('x')).value, 'fast'); assert.equal(a.signals[0].aborted, true); });
test('a call that is slow by nature waits longer before the second try', async () => { const a = set([async () => { await wait(150); return good('patient') }, () => good('raced')]); assert.equal((await a.ask('x', undefined, { waitForBackup: 400 })).value, 'patient'); await wait(300); assert.equal(a.tries(), 1); });
test('a slow first answer still counts if the second try is refused', async () => { const a = set([async () => { await wait(120); return good('late'); }, () => busy]); assert.equal((await a.ask('x')).value, 'late'); });
test('never more than four tries', async () => { const a = set(Array(9).fill(() => busy)); await assert.rejects(a.ask('x'), /busy/); assert.equal(a.tries(), 4); });
test('the limit holds and survives a restart', async () => { const a = set([() => good('1'), () => good('2')], 1); await a.ask('x'); await assert.rejects(a.ask('x'), /limit of 1/); assert.equal(a.tries(), 1); assert.equal(makeAsk({ file: a.file, cap: 1 }).left(), 0); });
