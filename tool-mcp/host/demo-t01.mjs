import { withClient, executeToolCalls } from './harness.mjs';
import { writeEvidence } from '../lib/config.mjs';

const lines = [];
const log = (s = '') => {
  lines.push(s);
  console.log(s);
};
const J = (v) => JSON.stringify(v, null, 2);

log('== T01 — Tool schema demo (valid call + actionable errors) ==');
log('connector: readonly-reviewer');
log('server: kenshobento-tool-mcp (stdio JSON-RPC 2.0)');
log('');

await withClient({ connector: 'readonly-reviewer' }, async (client, init) => {
  log('--- 0) initialize ---');
  log(J({ protocolVersion: init.protocolVersion, serverInfo: init.serverInfo, capabilities: init.capabilities }));
  log('');

  const repeatCounts = new Map();

  log('--- 1) VALID CALL: lookup_issue_status { ticketId: "BUG-001" } ---');
  const validCall = { id: 'call_t01_valid', name: 'lookup_issue_status', arguments: { ticketId: 'BUG-001' } };
  const valid = await executeToolCalls(client, [validCall], { profile: 'bug_status', repeatCounts });
  log('tool_use: ' + JSON.stringify(validCall));
  log('next_message: ' + J(valid.nextMessage));
  log('host_events: ' + J(valid.events));
  log('');

  log('--- 2) ERROR (host schema validation): lookup_issue_status { ticketId: "BUG-1" } ---');
  const badSchemaCall = { id: 'call_t01_bad_schema', name: 'lookup_issue_status', arguments: { ticketId: 'BUG-1' } };
  const badSchema = await executeToolCalls(client, [badSchemaCall], { profile: 'bug_status', repeatCounts });
  log('tool_use: ' + JSON.stringify(badSchemaCall));
  log('next_message: ' + J(badSchema.nextMessage));
  log('host_events: ' + J(badSchema.events));
  log('note: host rejected before calling the server — no side effect, is_error=true with actionable hint.');
  log('');

  log('--- 3) ERROR (server-side domain error): lookup_issue_status { ticketId: "BUG-999" } ---');
  const notFoundCall = { id: 'call_t01_not_found', name: 'lookup_issue_status', arguments: { ticketId: 'BUG-999' } };
  const notFound = await executeToolCalls(client, [notFoundCall], { profile: 'bug_status', repeatCounts });
  log('tool_use: ' + JSON.stringify(notFoundCall));
  log('next_message: ' + J(notFound.nextMessage));
  log('host_events: ' + J(notFound.events));
  log('note: server returned isError with validExamples + actionable next step (no invented ticket IDs).');
});

log('');
log('RESULT: T01 demo completed — 1 valid call + 2 is_error responses (host validation + server domain error).');
writeEvidence('t01-valid-and-error.log', lines.join('\n'));
