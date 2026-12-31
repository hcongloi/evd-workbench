#!/usr/bin/env node
/* Deterministic tests for tool-mcp: protocol, validation, pagination, permissions,
   idempotency, parallel results, repeat guard, redaction, profiles, tool_choice policy. */
import { withClient, executeToolCalls, exposedToolDefs, sanitizeTraceRecord } from '../host/harness.mjs';
import { buildModelRequest, toolsForProfile } from '../host/request-builder.mjs';
import { loadToolSchemas, getToolMap, readJson, writeEvidence } from '../lib/config.mjs';
import { validateToolInput } from '../lib/validate.mjs';
import { containsSecret } from '../lib/safety.mjs';

const lines = [];
let passed = 0;
let failed = 0;
const log = (s = '') => {
  lines.push(s);
  console.log(s);
};
function assert(cond, msg) {
  if (cond) {
    passed++;
    log('PASS: ' + msg);
  } else {
    failed++;
    log('FAIL: ' + msg);
  }
}
const parseBlock = (b) => {
  try {
    return JSON.parse(b.content?.[0]?.text || '{}');
  } catch {
    return null;
  }
};

log('== tool-mcp deterministic tests ==');
log('timestamp: ' + new Date().toISOString());
log('');

// 1) Schema validation (T01)
{
  log('--- 1) Schema validation & actionable errors ---');
  const tools = getToolMap();
  const lookup = tools.get('lookup_issue_status');
  const ok = validateToolInput(lookup, { ticketId: 'BUG-001' });
  assert(ok.ok, 'lookup_issue_status accepts BUG-001');
  const bad = validateToolInput(lookup, { ticketId: 'BUG-1' });
  assert(!bad.ok, 'lookup_issue_status rejects BUG-1');
  assert(bad.message.includes('INVALID_ARGUMENTS') && bad.message.includes('BUG-001') && bad.message.includes('pattern'), 'invalid arg error is actionable (mentions format/hint/retry)');
  const extra = validateToolInput(lookup, { ticketId: 'BUG-001', extra: 1 });
  assert(!extra.ok && extra.message.includes('additionalProperties'), 'strict schema rejects unknown extra field');
  const missing = validateToolInput(lookup, {});
  assert(!missing.ok && missing.message.includes('required'), 'strict schema rejects missing required field');
  const search = tools.get('search_testcases');
  const badLimit = validateToolInput(search, { limit: 21 });
  assert(!badLimit.ok && badLimit.message.includes('<= 20'), 'limit boundary validated (<=20)');
  assert(tools.get('update_testcase_status').annotations.idempotentHint === true && tools.get('delete_testcase').annotations.destructiveHint === true, 'annotations describe idempotent write / destructive delete');
}

// 2) Protocol: initialize, tools/resources/prompts, calls, errors (T01/T02)
await withClient({ connector: 'readonly-reviewer' }, async (client, init) => {
  log('');
  log('--- 2) MCP protocol: initialize, tools/resources/prompts, calls, errors ---');
  assert(init.protocolVersion === '2025-06-18' && init.serverInfo.name === 'kenshobento-tool-mcp', 'initialize negotiates protocol + serverInfo');
  assert(Boolean(init.capabilities.tools && init.capabilities.resources && init.capabilities.prompts), 'capabilities expose tools, resources, prompts');

  const listed = await client.listTools();
  const names = listed.tools.map((t) => t.name).sort();
  assert(
    names.join(',') === 'get_testcase,lookup_issue_status,search_glossary,search_testcases',
    'readonly connector exposes only the 4 read tools (least privilege; update/delete hidden)',
  );
  assert(listed.tools.every((t) => t.inputSchema && t.inputSchema.additionalProperties === false && t.strict === true), 'exposed tools carry strict inputSchema');

  const resources = await client.listResources();
  assert(resources.resources.length === 3 && resources.resources.some((r) => r.uri === 'kenshobento://testcases/progress'), 'resources/list lists 3 resources');
  const progress = await client.readResource('kenshobento://testcases/progress');
  const progressJson = JSON.parse(progress.contents[0].text);
  assert(progressJson.total === 12 && progressJson.counts.fail === 2, 'resources/read progress computes counts from data');
  const requirement = await client.readResource('kenshobento://requirements/REQ-EW-101');
  assert(requirement.contents[0].text.includes('REQ-EW-101'), 'resources/read requirement serves mock requirement text');
  let unknownResErr = '';
  try {
    await client.readResource('kenshobento://nope');
  } catch (e) {
    unknownResErr = e.message;
  }
  assert(unknownResErr.includes('Unknown resource URI') && unknownResErr.includes('resources/list'), 'unknown resource returns actionable protocol error');
  const prompts = await client.listPrompts();
  assert(prompts.prompts.length === 3 && prompts.prompts.some((p) => p.name === 'bug_triage_summary'), 'prompts/list returns server prompt templates');
  const p = await client.getPrompt('bug_triage_summary', { ticketId: 'BUG-002' });
  assert(p.messages[0].content.text.includes('lookup_issue_status') && p.messages[0].content.text.includes('BUG-002'), 'prompts/get renders prompt with arguments');
  let badPrompt = '';
  try {
    await client.getPrompt('bug_triage_summary', { ticketId: 'bad' });
  } catch (e) {
    badPrompt = e.message;
  }
  assert(badPrompt.includes('BUG-NNN'), 'prompts/get validates arguments with actionable error');

  log('');
  log('--- 3) Tool calls: lookup, get, search pagination, glossary, domain errors ---');
  const okCall = { id: 'tc_lookup', name: 'lookup_issue_status', arguments: { ticketId: 'BUG-001' } };
  const okRes = await executeToolCalls(client, [okCall], { profile: 'bug_status' });
  const okPayload = parseBlock(okRes.nextMessage.content[0]);
  assert(okRes.nextMessage.content[0].is_error === false && okPayload.status === 'Open' && okPayload.assignee === 'Nguyễn Minh', 'lookup_issue_status returns structured issue data');

  const badDirect = await client.callTool('lookup_issue_status', { ticketId: 'BUG-1' });
  assert(badDirect.isError === true && badDirect.structuredContent.code === 'INVALID_ARGUMENTS' && badDirect.content[0].text.includes('BUG-001'), 'server rejects invalid arguments with INVALID_ARGUMENTS + hint');

  const unknownTool = await client.callTool('search_issues', {});
  assert(unknownTool.isError === true && unknownTool.structuredContent.code === 'UNKNOWN_TOOL', 'server rejects unknown tool name with UNKNOWN_TOOL');

  const notFoundCall = { id: 'tc_not_found', name: 'lookup_issue_status', arguments: { ticketId: 'BUG-999' } };
  const notFound = await executeToolCalls(client, [notFoundCall], { profile: 'bug_status' });
  assert(notFound.nextMessage.content[0].is_error === true && notFound.nextMessage.content[0].content[0].text.includes('ISSUE_NOT_FOUND') && notFound.nextMessage.content[0].content[0].text.includes('BUG-001'), 'unknown issue returns is_error ISSUE_NOT_FOUND with valid examples');

  const tcRes = await client.callTool('get_testcase', { tcId: 'TC_UT_001' });
  assert(tcRes.isError === false && tcRes.structuredContent.id === 'TC_UT_001' && tcRes.structuredContent.steps.includes('ログイン'), 'get_testcase returns full readable detail');
  const tcMissing = await client.callTool('get_testcase', { tcId: 'TC_UT_999' });
  assert(tcMissing.isError === true && tcMissing.structuredContent.code === 'TESTCASE_NOT_FOUND' && tcMissing.content[0].text.includes('search_testcases'), 'missing testcase returns actionable error suggesting search_testcases');

  const page1 = await client.callTool('search_testcases', { module: 'Login', limit: 2 });
  const d1 = page1.structuredContent;
  assert(d1.returned === 2 && d1.total === 4 && d1.truncated === true && typeof d1.nextCursor === 'string', 'search_testcases paginates with nextCursor/truncated');
  const page2 = await client.callTool('search_testcases', { module: 'Login', limit: 2, cursor: d1.nextCursor });
  const d2 = page2.structuredContent;
  assert(d1.items.every((it) => !d2.items.some((x) => x.id === it.id)) && d2.items.every((it) => /^TC_(UT|IT)_\d{3}$/.test(it.id)), 'page 2 has no overlap and readable IDs');
  assert(d2.nextCursor === null && d2.truncated === false, 'last page returns nextCursor=null');
  const badCursor = await client.callTool('search_testcases', { cursor: 'not-a-cursor' });
  assert(badCursor.isError === true && badCursor.structuredContent.code === 'INVALID_CURSOR', 'invalid cursor returns actionable INVALID_CURSOR');
  const gloss = await client.callTool('search_glossary', { query: '不具合' });
  assert(gloss.structuredContent.items[0].term_vi === 'lỗi (bug)', 'search_glossary returns matching JP→VI term');

  log('');
  log('--- 4) Parallel tool calls: all results in ONE next message with matching ids ---');
  const calls = [
    { id: 'par_1', name: 'lookup_issue_status', arguments: { ticketId: 'BUG-001' } },
    { id: 'par_2', name: 'search_testcases', arguments: { module: 'Login', limit: 2 } },
    { id: 'par_3', name: 'get_testcase', arguments: { tcId: 'BAD-ID' } },
    { id: 'par_4', name: 'get_testcase', arguments: { tcId: 'TC_UT_999' } },
  ];
  const parallel = await executeToolCalls(client, calls, { profile: 'readonly_triage' });
  const blocks = parallel.nextMessage.content;
  assert(blocks.length === 4 && calls.every((c, i) => blocks[i].tool_use_id === c.id), 'every parallel call has a tool_result with matching tool_use_id in one message');
  assert(blocks.map((b) => b.is_error).join(',') === 'false,false,true,true', 'parallel successes false + failures true (is_error)');
  assert(
    blocks.every((b) => b.is_error || b.content[0].type === 'text') &&
      blocks[2].content[0].text.includes('INVALID_ARGUMENTS') &&
      blocks[2].content[0].text.includes('TC_UT_001') &&
      blocks[3].content[0].text.includes('TESTCASE_NOT_FOUND'),
    'failure blocks carry actionable text (schema hint / not-found suggestion)',
  );

  log('');
  log('--- 5) Repeat guard (infinite-loop guard) ---');
  const repeatCalls = { id: 'loop', name: 'lookup_issue_status', arguments: { ticketId: 'BUG-002' } };
  const repeatCounts = new Map();
  let lastLoopRes;
  for (let i = 0; i < 4; i++) {
    lastLoopRes = await executeToolCalls(client, [{ ...repeatCalls, id: 'loop_' + i }], { profile: 'bug_status', repeatCounts });
  }
  assert(lastLoopRes.nextMessage.content[0].is_error === true && lastLoopRes.details[0].code === 'LOOP_GUARD', '4th identical call rejected with LOOP_GUARD');

  log('');
  log('--- 6) Task tool profiles (only tools the task needs) ---');
  assert(exposedToolDefs('bug_status').map((t) => t.name).join(',') === 'lookup_issue_status', 'bug_status profile exposes only lookup_issue_status');
  assert(exposedToolDefs('tester_update').map((t) => t.name).join(',') === 'update_testcase_status', 'tester_update profile exposes only update_testcase_status');
  assert(toolsForProfile('glossary_lookup').map((t) => t.name).join(',') === 'search_glossary', 'request-builder uses the same profile filter');
  const profCalls = [
    { id: 'prof_ok', name: 'lookup_issue_status', arguments: { ticketId: 'BUG-003' } },
    { id: 'prof_bad', name: 'search_testcases', arguments: { module: 'Login' } },
  ];
  const profRes = await executeToolCalls(client, profCalls, { profile: 'bug_status' });
  assert(profRes.nextMessage.content[0].is_error === false && profRes.nextMessage.content[1].is_error === true && profRes.nextMessage.content[1].content[0].text.includes('TOOL_NOT_IN_TASK_PROFILE'), 'call outside task profile rejected with TOOL_NOT_IN_TASK_PROFILE');

  log('');
  log('--- 7) Host deny (delete_testcase) + server-side scope deny + state unchanged ---');
  const deleteArgs = { tcId: 'TC_UT_005', confirm: true, idempotencyKey: 'idem_test_delete_0001' };
  const hostDeny = await executeToolCalls(client, [{ id: 'deny_host', name: 'delete_testcase', arguments: deleteArgs }], { profile: 'admin_maintenance' });
  assert(hostDeny.nextMessage.content[0].is_error === true && hostDeny.details[0].code === 'PERMISSION_DENIED', 'host rule denies delete_testcase with PERMISSION_DENIED');
  assert(hostDeny.events.some((e) => e.type === 'permission_decision' && e.result === 'denied'), 'host trace records deny decision');
  const directDelete = await client.callTool('delete_testcase', deleteArgs);
  assert(directDelete.isError === true && directDelete.structuredContent.code === 'PERMISSION_DENIED' && /testcases:delete/.test(directDelete.content[0].text), 'server independently denies delete (missing testcases:delete scope)');
  const stillThere = await client.callTool('get_testcase', { tcId: 'TC_UT_005' });
  assert(stillThere.isError === false && stillThere.structuredContent.id === 'TC_UT_005', 'denied delete left TC_UT_005 intact');
});

// 3) tester-writer: ask rule, approvals, idempotency, fail note rule
await withClient({ connector: 'tester-writer' }, async (client) => {
  log('');
  log('--- 8) Ask rule + human approval + idempotency + fail note requirement ---');
  const base = { id: 'ask_1', name: 'update_testcase_status', arguments: { tcId: 'TC_UT_003', status: 'pass', note: '検索テストOK', idempotencyKey: 'idem_test_tc_ut_003_pass_01' } };
  const pending = await executeToolCalls(client, [base], { profile: 'tester_update' });
  assert(pending.nextMessage.content[0].is_error === true && pending.details[0].code === 'APPROVAL_REQUIRED' && pending.events.some((e) => e.type === 'permission_decision' && e.result === 'approval_required'), 'ask rule blocks write until explicit approval');
  const approved = await executeToolCalls(client, [{ ...base, id: 'ask_2' }], { profile: 'tester_update', approvals: ['ask_2'] });
  const p1 = parseBlock(approved.nextMessage.content[0]);
  assert(approved.nextMessage.content[0].is_error === false && p1.idempotentReplay === false && p1.status === 'pass', 'approved write succeeds and updates status');
  const replay = await executeToolCalls(client, [{ ...base, id: 'ask_3' }], { profile: 'tester_update', approvals: ['ask_3'] });
  const p2 = parseBlock(replay.nextMessage.content[0]);
  assert(p2.idempotentReplay === true && p2.updatedAt === p1.updatedAt, 'identical retry with same idempotencyKey replays stored result (no duplicate side effect)');
  const reusedDifferent = await executeToolCalls(
    client,
    [{ id: 'ask_4', name: 'update_testcase_status', arguments: { tcId: 'TC_UT_003', status: 'blocked', note: 'diff', idempotencyKey: 'idem_test_tc_ut_003_pass_01' } }],
    { profile: 'tester_update', approvals: ['ask_4'] },
  );
  assert(reusedDifferent.nextMessage.content[0].is_error === true && reusedDifferent.details[0].code === 'IDEMPOTENCY_KEY_REUSED', 'same idempotencyKey with different args rejected (IDEMPOTENCY_KEY_REUSED)');
  const failNoNote = await executeToolCalls(
    client,
    [{ id: 'ask_5', name: 'update_testcase_status', arguments: { tcId: 'TC_UT_005', status: 'fail', idempotencyKey: 'idem_test_fail_no_note_01' } }],
    { profile: 'tester_update', approvals: ['ask_5'] },
  );
  assert(failNoNote.nextMessage.content[0].is_error === true && failNoNote.details[0].code === 'NOTE_REQUIRED', 'status=fail without note rejected server-side (NOTE_REQUIRED)');
});

// 4) Redaction & tool-choice policy & dataset integrity
{
  log('');
  log('--- 9) Token redaction in trace ---');
  const secret = 'tok_test_secret_1234567890abcdef';
  const rawTrace = { headers: { Authorization: `Bearer ${secret}` }, env: { MCP_AUTH_TOKEN: secret }, note: `leak? ${secret}` };
  const redacted = sanitizeTraceRecord(rawTrace, [secret]);
  const s = JSON.stringify(redacted);
  assert(!s.includes(secret) && !containsSecret(s, [secret]) && s.includes('[REDACTED]'), 'sanitizeTraceRecord redacts Bearer/tok_ credentials and scan passes');

  log('');
  log('--- 10) tool_choice auto/none + strict tool use policy ---');
  const opus = buildModelRequest({ model: 'claude-opus-5-5', profile: 'bug_status', messages: [] });
  assert(opus.tool_choice.type === 'auto', 'Claude Opus 5.5 with tools uses tool_choice auto');
  assert((opus.tools || []).every((t) => t.strict === true && t.input_schema.additionalProperties === false), 'strict tool use enabled with strict schema');
  const sonnetNoTools = buildModelRequest({ model: 'claude-sonnet-5-5', tools: [], messages: [] });
  assert(sonnetNoTools.tool_choice.type === 'none' && !sonnetNoTools.tools, 'Claude Sonnet 5.5 without tools uses tool_choice none');
  let e1 = '';
  try {
    buildModelRequest({ model: 'claude-sonnet-5-5', profile: 'bug_status', toolChoicePreference: { type: 'any' } });
  } catch (e) {
    e1 = e.message;
  }
  let e2 = '';
  try {
    buildModelRequest({ model: 'claude-opus-5-5', profile: 'bug_status', toolChoicePreference: { type: 'tool', name: 'lookup_issue_status' } });
  } catch (e) {
    e2 = e.message;
  }
  assert(/FORCED_TOOL_CHOICE_UNSUPPORTED/.test(e1) && /FORCED_TOOL_CHOICE_UNSUPPORTED/.test(e2), 'forced tool choice (any/named) rejected on models that reject it');
  const ds = buildModelRequest({ model: 'deepseek/deepseek-v4.1-flash', profile: 'bug_status', toolChoicePreference: { type: 'any' } });
  assert(ds.tool_choice.type === 'any', 'model that supports forced choice accepts any when explicitly requested');

  log('');
  log('--- 11) Labelled eval dataset integrity ---');
  const dsSet = readJson('eval/tool-selection-cases.json');
  const caseIds = dsSet.cases.map((c) => c.id);
  assert(new Set(caseIds).size === caseIds.length && dsSet.cases.length >= 20, 'labelled dataset has unique IDs and >=20 cases');
  const toolSchemas = getToolMap();
  let datasetOk = true;
  for (const c of dsSet.cases) {
    if (c.expectedTool !== null) {
      const def = toolSchemas.get(c.expectedTool);
      if (!def) datasetOk = false;
      const props = def ? Object.keys(def.inputSchema.properties || {}) : [];
      for (const k of Object.keys(c.expectedArgs || {})) if (!props.includes(k)) datasetOk = false;
    } else if (Object.keys(c.expectedArgs || {}).length > 0) datasetOk = false;
  }
  assert(datasetOk, 'every expectedTool exists and every expectedArg key is in the tool inputSchema');
}

log('');
log(`RESULT: ${passed} passed, ${failed} failed`);
if (process.argv.includes('--write-evidence')) {
  writeEvidence('g3-tests.log', lines.join('\n'));
  log('wrote issue evidence log');
}
process.exit(failed === 0 ? 0 : 1);
