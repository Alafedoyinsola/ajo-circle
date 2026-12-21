// Step 1: confirm the key works and see what the tools expect. Read-only, uses no metered calls.
import { connect, listTools, call } from './app/meko.mjs';
try {
  await connect();
  const tools = await listTools();
  console.log(`Connected. ${tools.length} tools.`);
  for (const t of tools) console.log(`- ${t.name}(${Object.keys(t.inputSchema?.properties ?? {}).join(', ')}) required: ${(t.inputSchema?.required ?? []).join(', ') || 'none'}`);
  if (tools.some(t => t.name === 'datapack_list')) console.log('\nDatapacks:', JSON.stringify(await call('datapack_list'), null, 1).slice(0, 1500));
} catch (e) { console.error('Not connected:', e.message); process.exitCode = 1; }
