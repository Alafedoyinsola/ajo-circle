// Agent A saves fictional facts; agent B (own session + conversation) must find them.
// Usage: node share-test.mjs save | node --env-file=.env share-test.mjs find
import { connect, call } from '../app/meko.mjs';
const mode = process.argv[2];
const timed = async (name, args) => { const t = performance.now(); const r = await call(name, args); return { r, ms: Math.round(performance.now() - t) }; };
const show = (l, x, n = 900) => console.log(l, (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, n));
await connect();
const agent_id = mode === 'save' ? 'agent_a_support' : 'agent_b_support';
const conv = await call('conversation_create', { agent_id, title: `share test: ${mode}` });
show('conversation:', conv, 500);
const conversation_id = conv.conversation_id ?? conv.id ?? conv.conversation?.id;
if (!conversation_id) throw new Error('no conversation id in reply');
if (mode === 'save') {
  const packs = await call('datapack_list', { conversation_id }); show('datapacks:', packs, 900);
  for (const text of [
    'Lumo Store: checkout error E-417 for EU cards is caused by a 3DS timeout. Fix: raise the issuer timeout to 12 seconds. Shipped in v2.14.',
    'Lumo Store: refunds over 200 euros need approval from the finance lead before they are sent.',
    'Lumo Store: login loop on Safari 19 is caused by the strict cookie setting. Fix: set SameSite=Lax on the session cookie.',
    'Lumo Store: the nightly stock sync runs at 02:00 UTC and must not be restarted while it is running.',
  ]) { const { r, ms } = await timed('memory_add', { text, conversation_id, agent_id }); show(`memory_add ${ms}ms:`, r, 250); }
  const { r, ms } = await timed('conversation_add_message', { conversation_id, agent_id, input: 'Customer says gift cards show a zero balance in the Lumo Store app. What fixed it?', output: 'The balance cache was stale. Clearing the gift-card cache key fixed it at once.' });
  show(`conversation_add_message ${ms}ms:`, r, 300);
} else {
  for (const [tool, query] of [
    ['context_search', 'European customers cannot pay, checkout fails. What do we know?'],
    ['context_search', 'gift card balance shows zero'],
    ['context_search', 'user keeps getting logged out and back in on an iPhone browser'],
    ['context_search', 'How do we configure the drone delivery fleet?'],
    ['memory_search', 'refund approval limit'],
  ]) {
    const { r, ms } = await timed(tool, { query, conversation_id, agent_id, limit: 3 });
    console.log(`\n### ${tool}: "${query}" ${ms}ms, ${JSON.stringify(r).length} chars returned`);
    show('', r, 2200);
  }
}
