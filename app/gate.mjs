// Privacy gate. Agents never touch Meko directly: they get only the few functions below.
// - a member's agent reads and writes that member's own datapack, and nothing else private
// - nothing reaches the circle until the person approves that exact text
// - results are plain text: no memory IDs, names or emails to misuse
import { randomUUID, createHash } from 'node:crypto';

export async function openCircle({ call }, members) {
  const setup = await call('conversation_create', { agent_id: 'ajo_setup', title: 'open circle' });
  const have = await call('datapack_list', { conversation_id: setup.id, limit: 100 });
  const pack = async name => (have.find(p => p.datapack_name === name)
    ?? await call('datapack_create', { name, conversation_id: setup.id })).datapack_id;
  const open = async (agent_id, datapack_id) => ({ agent_id, datapack_id,
    conversation_id: (await call('conversation_create', { agent_id, title: agent_id, datapack_id })).id });

  const circlePack = await pack('ajo-circle');
  const searchCircle = at => async (query, limit = 5) =>
    (await call('knowledgebase_search', { ...at, query, limit })).results.map(r => r.chunk_text);

  const seats = {};
  await Promise.all(members.map(async name => {
    const own = await open(`${name}_agent`, await pack(`ajo-${name}`));
    const shared = await open(`${name}_agent`, circlePack);
    const drafts = new Map();
    seats[name] = {
      agent: Object.freeze({
        remember: async text => { await call('memory_add', { ...own, text }); },
        // Meko drops notes that do not resemble the query, so callers should ask several specific questions
        recall: async (query, limit = 5) => ((await call('context_search', { ...own, query, limit, force_source: 'memory' })).results?.memory ?? []).map(m => m.memory),
        searchCircle: searchCircle(shared),
        askToShare: text => { const id = randomUUID(); drafts.set(id, String(text)); return id; },
      }),
      // Held by the app and driven by the person's own tap. Never handed to an agent.
      person: Object.freeze({
        notes: async () => ((await call('memory_get_all', { ...own, page_size: 100 })).memories ?? []).map(m => m.memory ?? m.data),
        forget: async text => {
          const mine = (await call('memory_get_all', { ...own, page_size: 100 })).memories ?? [];
          await Promise.all(mine.filter(m => (m.memory ?? m.data) === text).map(m => call('memory_delete_by_id', { ...own, memory_id: m.id })));
        },
        review: id => drafts.get(id),
        reject: id => drafts.delete(id),
        approve: async (id, textSeen) => {
          const text = drafts.get(id);
          if (text === undefined) throw new Error('Nothing waiting for approval');
          if (text !== textSeen) throw new Error('The text is not the one that was reviewed');
          drafts.delete(id);
          const saved = await call('memory_add', { ...shared, text });
          await call('memory_promote', { ...shared, memory_ids: [saved.results[0].id] });
        },
      }),
    };
  }));
  const at = await open('circle_agent', circlePack);
  // Held by the app, not by an agent. Everything here is already shared with the whole circle.
  const promote = async (where, text) => {
    const saved = await call('memory_add', { ...where, text });
    await call('memory_promote', { ...where, memory_ids: [saved.results[0].id] });
  };
  const book = Object.freeze({
    record: text => promote(at, text),
    addDocument: async (filename, buf) => {
      const up = await call('knowledgebase_upload_document', { ...at, filename, size: buf.length,
        content_hash: createHash('sha256').update(buf).digest('hex'), content_head_base64: buf.subarray(0, 3072).toString('base64') });
      if (up.already_uploaded) return;
      const form = new FormData();
      for (const [k, v] of Object.entries(up.fields)) form.append(k, v);
      form.append('file', new Blob([buf]), filename);
      const res = await fetch(up.url, { method: 'POST', body: form, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`Document upload failed (${res.status})`);
    },
    saveStatement: (filename, text) => call('artifact_put', { ...at, filename, content_type: 'text/markdown', content_base64: Buffer.from(text).toString('base64') }),
    trace: (input, output, reasoning, plan) => call('conversation_add_message', { ...at, input, output, reasoning, plan }),
    tokens: (name, model, u) => call('track_token_usage', { conversation_id: at.conversation_id, datapack_id: circlePack, name, model, input_tokens: u.input, output_tokens: u.output, total_tokens: u.input + u.output }),
    // Meko also writes memories of its own from the recorded decisions. Facts the circle uses are promoted, so they are not in this list.
    clearAutomatic: async () => { for (const m of (await call('memory_get_all', { ...at, page_size: 100 })).memories ?? []) await call('memory_delete_by_id', { ...at, memory_id: m.id }); },
    // Removes facts by the exact texts given, so a demo can start again without touching the rules or older history.
    remove: async list => {
      for (const text of list) {
        const hits = (await call('knowledgebase_search', { ...at, query: text, limit: 10 })).results.filter(r => r.chunk_text === text);
        for (const document_id of new Set(hits.map(h => h.document_id)))
          await call('knowledgebase_delete_document', { document_id, conversation_id: at.conversation_id, datapack_id: circlePack }).catch(() => {});
      }
    },
  });
  return { seats, book, circleAgent: Object.freeze({ searchCircle: searchCircle(at) }) };
}
