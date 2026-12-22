// Gemini, with a hard limit on tries that survives restarts, so a bug or a busy day cannot run up a bill.
import fs from 'node:fs'; import { chat } from './trace.mjs';
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
const wait = ms => new Promise(r => setTimeout(r, ms));
class Fatal extends Error {}

export function makeAsk({ file, cap, slowMs = 3000, backoffMs = 1500, fetcher = fetch }) {
  let used = 0; try { used = JSON.parse(fs.readFileSync(file, 'utf8')).used; } catch {}
  const attempt = (model, prompt, schema, signal, which) => chat(model, which, prompt, async () => {
    if (used >= cap) throw new Fatal(`The limit of ${cap} AI calls is used up. Raise AI_CALL_LIMIT to go on.`);
    fs.writeFileSync(file, JSON.stringify({ used: ++used }));
    const res = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' }, signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]),
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0, maxOutputTokens: 2048, ...(schema && { responseMimeType: 'application/json', responseSchema: schema }) } }) });
    if (res.status === 503 || res.status === 429) throw Object.assign(new Error('busy'), { status: res.status });
    const j = await res.json();
    if (!res.ok) throw new Fatal(`The AI service refused the request (${res.status}).`);
    const text = (j.candidates?.[0]?.content?.parts ?? []).filter(p => !p.thought).map(p => p.text ?? '').join('').trim();
    const u = j.usageMetadata ?? {};
    return { value: schema ? JSON.parse(text) : text, text, model, usage: { input: u.promptTokenCount ?? 0, output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0), thoughts: u.thoughtsTokenCount ?? 0 } };
  });
  // At most 4 tries. The second model starts when the first is refused or slow, and the first good answer wins.
  // waitForBackup: how long a slow answer may take before the second model starts. Set it above the call's usual time,
  // or both models do the whole job and one answer is thrown away (Sentry traces showed this on every circle decision).
  const ask = async (prompt, schema, { waitForBackup = slowMs } = {}) => {
    for (let round = 0; round < 2; round++) {
      if (round) await wait(backoffMs);
      const stop = new AbortController(), slow = new AbortController();
      const first = attempt(MODELS[0], prompt, schema, stop.signal, round ? 'retry' : 'first');
      const second = Promise.race([wait(waitForBackup), first.then(() => new Promise(() => {}), () => {})])
        .then(() => { if (slow.signal.aborted) throw new Error('not needed'); return attempt(MODELS[1], prompt, schema, stop.signal, 'backup'); });
      try { return await Promise.any([first, second]); }
      catch (e) { const fatal = e.errors?.find(x => x instanceof Fatal); if (fatal) throw fatal; }
      finally { slow.abort(); stop.abort(); }
    }
    throw new Error('The AI service is busy. Please try again in a minute.');
  };
  return { ask, left: () => cap - used };
}
