// Optional Sentry Agent Tracing. With no SENTRY_DSN set, every function here only runs what it is given.
//
// What may be written into a trace depends on which agent is working:
//   TRACE_CONTENT=circle (default)  words only from the circle's agent, which sees nothing but shared facts.
//                                   Personal agents get timings, token counts and tool names, never words.
//   TRACE_CONTENT=all               every prompt, reply and tool result. This copies members' secrets into Sentry.
//   TRACE_CONTENT=none              no words at all.
// SENTRY_COPY=<file> also writes every envelope sent to Sentry into that file, so it can be checked for secrets.
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

const here = new AsyncLocalStorage();   // which agent is working right now: { name, kind: 'personal' | 'circle' }
let S = null, mode = 'circle';

export async function startTracing() {
  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn) return false;
  S = await import('@sentry/node');
  mode = process.env.TRACE_CONTENT ?? 'circle';
  // A relative path is read from the project folder, wherever the app was started from.
  const copy = process.env.SENTRY_COPY && path.resolve(fileURLToPath(new URL('../', import.meta.url)), process.env.SENTRY_COPY);
  if (copy) fs.mkdirSync(path.dirname(copy), { recursive: true });
  S.init({
    dsn, tracesSampleRate: 1, sendDefaultPii: false, environment: process.env.SENTRY_ENVIRONMENT ?? 'demo',
    integrations: integrations => integrations.filter(i => !['Console', 'Http'].includes(i.name)),
    transport: options => {
      const t = S.makeNodeTransport(options);
      return { ...t, send: envelope => { if (copy) fs.appendFileSync(copy, JSON.stringify(envelope) + '\n'); return t.send(envelope); } };
    },
  });
  return true;
}
export const tracing = () => Boolean(S);
export const setMode = m => { mode = m; };   // for tests
export const flush = () => S?.flush(5000);
const words = () => mode === 'all' || (mode === 'circle' && here.getStore()?.kind === 'circle');
const msg = (role, content) => JSON.stringify([{ role, parts: [{ type: 'text', content: String(content) }] }]);
// The reason a call failed, kept short so Sentry can group by it: http_429, http_503, cancelled (another call won first), or the error's class.
const failed = (span, e) => { span.setStatus({ code: 2, message: 'internal_error' }); span.setAttribute('error.type', e.name === 'AbortError' ? 'cancelled' : e.status ? `http_${e.status}` : e.constructor.name); };

// One HTTP request from the app's page. Its agent and tool spans hang under it in one trace.
export function request(name, conversation, user, fn) {
  if (!S) return fn();
  return S.withIsolationScope(() => {
    if (conversation) S.setConversationId(conversation);
    if (user) S.setUser({ id: user, username: user });
    return S.startSpan({ op: 'http.server', name, forceTransaction: true }, fn);
  });
}
export const conversation = id => S?.setConversationId(id);

// An agent run. Model calls and tool calls inside it are counted as this agent's.
export function agent(name, kind, task, fn) {
  return here.run({ name, kind }, () => !S ? fn() : S.startSpan({ op: 'gen_ai.invoke_agent', name: `invoke_agent ${name}`,
    attributes: { 'gen_ai.operation.name': 'invoke_agent', 'gen_ai.agent.name': name, 'ajo.agent.kind': kind, ...(words() && { 'gen_ai.input.messages': msg('user', task) }) } },
  async span => {
    try { const r = await fn(); if (words()) span.setAttribute('gen_ai.output.messages', msg('assistant', JSON.stringify(r ?? null))); return r; }
    catch (e) { failed(span, e); throw e; }
  }));
}

// One request to Gemini. `run` returns { value, text, usage: { input, output, thoughts } }.
export function chat(model, attempt, prompt, run) {
  if (!S) return run();
  const who = here.getStore();
  return S.startSpan({ op: 'gen_ai.chat', name: `chat ${model}`, attributes: {
    'gen_ai.operation.name': 'chat', 'gen_ai.provider.name': 'gcp.gemini', 'gen_ai.request.model': model, 'gen_ai.request.temperature': 0,
    'gen_ai.request.max_tokens': 2048, 'ajo.attempt': attempt, ...(who && { 'gen_ai.agent.name': who.name, 'ajo.agent.kind': who.kind }),
    ...(words() && { 'gen_ai.input.messages': msg('user', prompt) }) } },
  async span => {
    try {
      const r = await run();
      span.setAttributes({ 'gen_ai.response.model': model, 'gen_ai.usage.input_tokens': r.usage.input, 'gen_ai.usage.output_tokens': r.usage.output,
        'gen_ai.usage.reasoning.output_tokens': r.usage.thoughts ?? 0, 'gen_ai.usage.total_tokens': r.usage.input + r.usage.output,
        ...(words() && { 'gen_ai.output.messages': msg('assistant', r.text) }) });
      return r;
    } catch (e) { failed(span, e); throw e; }
  });
}

// One Meko MCP tool call.
export function tool(name, args, run) {
  if (!S) return run();
  const who = here.getStore();
  return S.startSpan({ op: 'gen_ai.execute_tool', name: `execute_tool ${name}`, onlyIfParent: true, attributes: {
    'gen_ai.operation.name': 'execute_tool', 'gen_ai.tool.name': name, 'gen_ai.tool.type': 'function', 'mcp.server.name': 'meko',
    ...(who && { 'gen_ai.agent.name': who.name, 'ajo.agent.kind': who.kind }),
    ...(words() && { 'gen_ai.tool.call.arguments': JSON.stringify(args).slice(0, 4000) }) } },
  async span => {
    try { const r = await run(); if (words()) span.setAttribute('gen_ai.tool.call.result', JSON.stringify(r ?? null).slice(0, 4000)); return r; }
    catch (e) { failed(span, e); throw e; }
  });
}
export const traceTools = call => (name, args) => tool(name, args, () => call(name, args));
