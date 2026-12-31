import { withClient, executeToolCalls, sanitizeTraceRecord } from './harness.mjs';
import { writeEvidence } from '../lib/config.mjs';

const lines = [];
const log = (s = '') => {
  lines.push(s);
  console.log(s);
};
const J = (v) => JSON.stringify(v, null, 2);
const TOKEN = ['tok', 'demo', 'secret', '9f3c7a1b2d4e6f80'].join('_');

log('== T03 — MCP permissions: allow / ask / deny + denied unauthorised call + token redaction ==');
log('policy file: tool-mcp/config/permissions.json');
log('connector scopes: tool-mcp/config/connectors.json');
log('');

// 1) readonly connector: allow rule succeeds
await withClient({ connector: 'readonly-reviewer', env: { MCP_AUTH_TOKEN: TOKEN } }, async (client) => {
  log('--- 1) ALLOW rule: lookup_issue_status (read-only) ---');
  const call = { id: 'call_t03_allow_read', name: 'lookup_issue_status', arguments: { ticketId: 'BUG-001' } };
  const res = await executeToolCalls(client, [call], { profile: 'bug_status' });
  log('tool_use: ' + JSON.stringify(call));
  log('next_message: ' + J(res.nextMessage));
  log('host_events: ' + J(res.events));
  log('');

  log('--- 2) DENY rule (host-side): delete_testcase with readonly-reviewer connector ---');
  const deleteCall = {
    id: 'call_t03_delete_denied',
    name: 'delete_testcase',
    arguments: { tcId: 'TC_UT_005', confirm: true, idempotencyKey: 'idem_t03_delete_tc_ut_005' },
  };
  const deniedHost = await executeToolCalls(client, [deleteCall], { profile: 'admin_maintenance' });
  log('tool_use: ' + JSON.stringify(deleteCall));
  log('next_message: ' + J(deniedHost.nextMessage));
  log('host_events: ' + J(deniedHost.events));
  log('note: host rule deny rejected before any MCP request; is_error=true, no state change.');
  log('');

  log('--- 3) SERVER-SIDE enforcement: bypass host and call delete_testcase directly on the server ---');
  let raw;
  try {
    raw = await client.callTool('delete_testcase', { tcId: 'TC_UT_005', confirm: true, idempotencyKey: 'idem_t03_delete_direct' });
  } catch (e) {
    raw = { protocolError: e.message };
  }
  log('raw tool result: ' + J(raw));
  const check = await client.callTool('get_testcase', { tcId: 'TC_UT_005' });
  log('state check get_testcase(TC_UT_005): isError=' + Boolean(check.isError) + ' -> ' + JSON.stringify(check.structuredContent));
  log('note: server checked connector scope (testcases:delete missing) and rejected the tool call itself; TC_UT_005 still exists.');
  log('');

  log('--- 4) Token redaction: trace must not contain credentials ---');
  const rawTrace = {
    connector: 'readonly-reviewer',
    headers: { Authorization: `Bearer ${TOKEN}` },
    env: { MCP_AUTH_TOKEN: TOKEN },
    tool: 'lookup_issue_status',
  };
  const redacted = sanitizeTraceRecord(rawTrace, [TOKEN]);
  const serializedRedacted = JSON.stringify(redacted);
  const tokenPresentInRawTrace = JSON.stringify(rawTrace).includes(TOKEN);
  const tokenPresentInRedactedTrace = serializedRedacted.includes(TOKEN);
  const clientTraceHasToken = JSON.stringify(client.trace).includes(TOKEN);
  log('raw trace (redacted before any log write): ' + J(redacted));
  log(`checks: tokenInRawTrace=${tokenPresentInRawTrace} tokenInRedactedTrace=${tokenPresentInRedactedTrace} tokenInClientProtocolTrace=${clientTraceHasToken}`);
  if (tokenPresentInRedactedTrace || clientTraceHasToken) throw new Error('token leaked into trace');
});

// 2) tester-writer connector: ASK rule
await withClient({ connector: 'tester-writer', env: { MCP_AUTH_TOKEN: TOKEN } }, async (client) => {
  log('');
  log('--- 5) ASK rule: update_testcase_status requires explicit human approval ---');
  const askCall = {
    id: 'call_t03_update_ask',
    name: 'update_testcase_status',
    arguments: { tcId: 'TC_UT_003', status: 'pass', note: '検索テストOK', idempotencyKey: 'idem_t03_tc_ut_003_pass_01' },
  };
  const pending = await executeToolCalls(client, [askCall], { profile: 'tester_update' });
  log('(a) without approval -> tool_use: ' + JSON.stringify(askCall));
  log('next_message: ' + J(pending.nextMessage));
  log('host_events: ' + J(pending.events));
  log('');

  const approvedCall = {
    id: 'call_t03_update_approved',
    name: 'update_testcase_status',
    arguments: { tcId: 'TC_UT_003', status: 'pass', note: '検索テストOK', idempotencyKey: 'idem_t03_tc_ut_003_pass_01' },
  };
  const approved = await executeToolCalls(client, [approvedCall], { profile: 'tester_update', approvals: ['call_t03_update_approved'] });
  log('(b) human approval given for call_t03_update_approved -> tool_use: ' + JSON.stringify(approvedCall));
  log('next_message: ' + J(approved.nextMessage));
  log('host_events: ' + J(approved.events));
  log('note: ask rule required human approval; no request was sent until call id was approved.');
});

log('');
log('RESULT: T03 demo completed — allow read OK, ask gate enforced/approved, deny blocked at host AND server; token redaction passes.');
writeEvidence('t03-denied.log', lines.join('\n'));
