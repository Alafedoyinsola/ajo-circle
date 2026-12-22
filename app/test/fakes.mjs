// Stand-ins for Meko and the model, so these run offline and free.
export function fakeMeko() {
  let n = 0; const packs = [], mem = [], kb = [], sent = [];
  const call = async (t, a) => {
    sent.push({ t, a });
    if (t === 'conversation_create') return { id: `c${++n}` };
    if (t === 'datapack_list') return packs;
    if (t === 'datapack_create') { const p = { datapack_id: `p${++n}`, datapack_name: a.name }; packs.push(p); return p; }
    if (t === 'memory_add') { const m = { id: `m${++n}`, memory: a.text, pack: a.datapack_id }; mem.push(m); return { results: [m] }; }
    if (t === 'memory_promote') { for (const id of a.memory_ids) { const i = mem.findIndex(m => m.id === id); kb.push({ chunk_text: mem[i].memory, document_id: `d${++n}`, pack: a.datapack_id }); mem.splice(i, 1); } return {}; }
    if (t === 'memory_get_all') return { memories: mem.filter(m => m.pack === a.datapack_id) };
    if (t === 'context_search') return { results: { memory: mem.filter(m => m.pack === a.datapack_id) } };
    if (t === 'knowledgebase_search') return { results: kb.filter(k => k.pack === a.datapack_id) };
    if (t === 'knowledgebase_delete_document') { kb.splice(kb.findIndex(k => k.document_id === a.document_id), 1); return {}; }
    if (t === 'memory_delete_by_id') { mem.splice(mem.findIndex(m => m.id === a.memory_id), 1); return {}; }
    return {};
  };
  return { call, sent, packs };
}
