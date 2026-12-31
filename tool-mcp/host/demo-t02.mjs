import { withClient, executeToolCalls } from './harness.mjs';
import { writeEvidence } from '../lib/config.mjs';

const lines = [];
const log = (s = '') => {
  lines.push(s);
  console.log(s);
};
const J = (v) => JSON.stringify(v, null, 2);

log('== T02 — MCP client ↔ server demo over stdio (JSON-RPC 2.0) ==');
log('host: tool-mcp/host/harness.mjs (MCP client)');
log('server: tool-mcp/server/mcp-server.mjs');
log('transport: stdio (local child process, one JSON-RPC message per line)');
log('connector: readonly-reviewer');
log('');

await withClient({ connector: 'readonly-reviewer' }, async (client, init) => {
  log('--- 1) initialize (capability negotiation) ---');
  log(J({ protocolVersion: init.protocolVersion, serverInfo: init.serverInfo, capabilities: init.capabilities }));
  log('');

  log('--- 2) tools/list (server primitive: tools) ---');
  const tools = await client.listTools();
  log(J({ count: tools.tools.length, tools: tools.tools.map((t) => ({ name: t.name, title: t.title, readOnlyHint: t.annotations?.readOnlyHint, strict: t.strict })) }));
  log('');

  log('--- 3) resources/list + resources/read (server primitive: resources) ---');
  const resources = await client.listResources();
  log('resources: ' + J(resources.resources));
  const read1 = await client.readResource('kenshobento://testcases/progress');
  log('read kenshobento://testcases/progress: ' + read1.contents[0].text.replace(/\s+/g, ' ').slice(0, 400));
  const read2 = await client.readResource('kenshobento://requirements/REQ-EW-101');
  log(`read kenshobento://requirements/REQ-EW-101: ${read2.contents[0].mimeType}, ${read2.contents[0].text.length} chars, starts="${read2.contents[0].text.slice(0, 70).replace(/\n/g, ' ')}…"`);
  log('');

  log('--- 4) prompts/list + prompts/get (server primitive: prompts) ---');
  const prompts = await client.listPrompts();
  log('prompts: ' + J(prompts.prompts.map((p) => ({ name: p.name, description: p.description, arguments: p.arguments.map((a) => a.name) }))));
  const prompt = await client.getPrompt('bug_triage_summary', { ticketId: 'BUG-002' });
  log('prompt/get bug_triage_summary -> ' + J(prompt));
  log('');

  log('--- 5) tools/call via host: lookup_issue_status { ticketId: "BUG-002" } ---');
  const call1 = { id: 'call_t02_lookup', name: 'lookup_issue_status', arguments: { ticketId: 'BUG-002' } };
  const r1 = await executeToolCalls(client, [call1], { profile: 'bug_status' });
  log('tool_use: ' + JSON.stringify(call1));
  log('next_message: ' + J(r1.nextMessage));
  log('host_events: ' + J(r1.events));
  log('');

  log('--- 6) tools/call via host: search_testcases { module: "Login", limit: 2 } (paginated) ---');
  const call2 = { id: 'call_t02_search', name: 'search_testcases', arguments: { module: 'Login', limit: 2 } };
  const r2 = await executeToolCalls(client, [call2], { profile: 'testcase_lookup' });
  log('tool_use: ' + JSON.stringify(call2));
  log('next_message: ' + J(r2.nextMessage));
  log('host_events: ' + J(r2.events));
});

log('');
log('RESULT: T02 demo completed — real MCP client called the stdio server (initialize, tools/list, tools/call, resources, prompts).');
writeEvidence('t02-client-server.log', lines.join('\n'));
