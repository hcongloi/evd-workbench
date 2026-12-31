import { withClient, executeToolCalls, exposedToolDefs } from './harness.mjs';
import { buildModelRequest } from './request-builder.mjs';
import { writeEvidence, configs } from '../lib/config.mjs';

const J = (v) => JSON.stringify(v, null, 2);
const parseText = (block) => {
  try {
    return JSON.parse(block.content?.[0]?.text || '{}');
  } catch {
    return block.content?.[0]?.text;
  }
};

// ---------- 1. G3 #5 AG03: every tool_result in next message, parallel together, failures is_error ----------
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[parallel] ' + s);
  };
  log('== G3 #5 (AG 03) — parallel tool calls: every tool_result in ONE next message with matching id ==');
  await withClient({ connector: 'readonly-reviewer' }, async (client) => {
    const calls = [
      { id: 'call_par_1', name: 'lookup_issue_status', arguments: { ticketId: 'BUG-001' } },
      { id: 'call_par_2', name: 'search_testcases', arguments: { module: 'Login', limit: 2 } },
      { id: 'call_par_3', name: 'get_testcase', arguments: { tcId: 'BAD-ID' } },
      { id: 'call_par_4', name: 'get_testcase', arguments: { tcId: 'TC_UT_999' } },
    ];
    const res = await executeToolCalls(client, calls, { profile: 'readonly_triage' });
    const blocks = res.nextMessage.content;
    const idsMatch = calls.length === blocks.length && calls.every((c, i) => blocks[i].tool_use_id === c.id);
    const errorsOk = blocks.map((b) => b.is_error).join(',') === 'false,false,true,true';
    log('model tool_use batch (parallel): ' + J(calls));
    log('next_message (single user message containing ALL tool_result blocks): ' + J(res.nextMessage));
    log('host details: ' + J(res.details));
    log('host events: ' + J(res.events));
    log(`assertions: blockCount=${blocks.length}/${calls.length} idsMatch=${idsMatch} isErrorPattern=${blocks.map((b) => b.is_error).join(',')} (expected false,false,true,true) errorsOk=${errorsOk}`);
    if (!idsMatch || !errorsOk) throw new Error('parallel tool_result assertion failed');
    log('error messages actionable:');
    blocks.filter((b) => b.is_error).forEach((b) => log(`  - ${b.tool_use_id}: ${b.content[0].text.split('\n')[0]}`));
    log('RESULT: all parallel results returned together; failures use is_error=true with actionable message; no missing/duplicate ids.');
  });
  writeEvidence('g3-parallel-results.log', lines.join('\n'));
}

// ---------- 2. G3 #6 AG04/PE11: only tools the task needs (tool profiles) ----------
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[profiles] ' + s);
  };
  log('== G3 #6 (AG 04 / PE 11) — tool profiles: expose ONLY the tools the task needs ==');
  log('profiles file: tool-mcp/config/tool-profiles.json');
  log(J(configs.profiles.profiles));
  log('');
  await withClient({ connector: 'readonly-reviewer' }, async (client) => {
    const exposedBugStatus = exposedToolDefs('bug_status').map((t) => t.name);
    log('exposed tools for profile "bug_status": ' + JSON.stringify(exposedBugStatus));
    const calls = [
      { id: 'call_prof_ok', name: 'lookup_issue_status', arguments: { ticketId: 'BUG-001' } },
      { id: 'call_prof_not_exposed', name: 'search_testcases', arguments: { module: 'Login' } },
    ];
    const res = await executeToolCalls(client, calls, { profile: 'bug_status' });
    const blocks = res.nextMessage.content;
    log('model tool_use batch: ' + J(calls));
    log('next_message: ' + J(res.nextMessage));
    log('host events: ' + J(res.events));
    const second = blocks[1];
    log(`assertion: allowedTools=${JSON.stringify(exposedBugStatus)} secondIsError=${second.is_error} code=${parseText(second)?.code || second.content[0].text.match(/^TOOL_NOT_IN_TASK_PROFILE/) ? 'TOOL_NOT_IN_TASK_PROFILE' : 'other'}`);
    if (exposedBugStatus.join(',') !== 'lookup_issue_status') throw new Error('profile exposure mismatch');
    if (!second.is_error || !second.content[0].text.includes('TOOL_NOT_IN_TASK_PROFILE')) throw new Error('profile rejection missing');
    log('RESULT: only lookup_issue_status exposed for bug_status task; calling search_testcases rejected before server call with TOOL_NOT_IN_TASK_PROFILE.');
  });
  writeEvidence('g3-tool-profiles.log', lines.join('\n'));
}

// ---------- 3. G3 #6 AG04/PE11: pagination/truncation + readable identifiers + idempotency key on writes ----------
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[shaping] ' + s);
  };
  log('== G3 #6 (AG 04 / PE 11) — paginated/truncated output, readable identifiers, idempotency on every write ==');
  log('');

  log('--- A) Paginated + truncated output with readable identifiers (search_testcases) ---');
  await withClient({ connector: 'readonly-reviewer' }, async (client) => {
    const p1 = await client.callTool('search_testcases', { limit: 2 });
    const d1 = p1.structuredContent;
    log('page 1 result: ' + J({ items: d1.items, total: d1.total, returned: d1.returned, nextCursor: d1.nextCursor, truncated: d1.truncated }));
    log('hint: ' + d1.hint);
    const p2 = await client.callTool('search_testcases', { limit: 2, cursor: d1.nextCursor });
    const d2 = p2.structuredContent;
    log('page 2 result: ' + J({ items: d2.items, total: d2.total, returned: d2.returned, nextCursor: d2.nextCursor, truncated: d2.truncated }));
    const readable = [...d1.items, ...d2.items].every((it) => /^TC_(UT|IT)_\d{3}$/.test(it.id));
    const noOverlap = d1.items.every((it) => !d2.items.some((x) => x.id === it.id));
    log(`assertions: readableIds=${readable} noOverlap=${noOverlap} pageSize=${d1.returned}/${d2.returned} nextCursorPresent=${Boolean(d1.nextCursor)} truncated=${d1.truncated}`);
    if (!d1.truncated || !d1.nextCursor || !readable || !noOverlap) throw new Error('pagination assertion failed');
  });
  log('');

  log('--- B) Idempotency key on every write + business validation NOTE_REQUIRED ---');
  await withClient({ connector: 'tester-writer' }, async (client) => {
    const failCall = {
      id: 'call_shape_fail_no_note',
      name: 'update_testcase_status',
      arguments: { tcId: 'TC_UT_005', status: 'fail', idempotencyKey: 'idem_g3_fail_missing_note_01' },
    };
    const failRes = await executeToolCalls(client, [failCall], { profile: 'tester_update', approvals: [failCall.id] });
    log('fail without note -> next_message: ' + J(failRes.nextMessage));
    if (!failRes.nextMessage.content[0].is_error) throw new Error('NOTE_REQUIRED expected');

    const write = {
      id: 'call_shape_update_1',
      name: 'update_testcase_status',
      arguments: { tcId: 'TC_UT_005', status: 'pass', note: 'reviewed OK', idempotencyKey: 'idem_g3_shape_tc_ut_005_pass_01' },
    };
    const w1 = await executeToolCalls(client, [write], { profile: 'tester_update', approvals: [write.id] });
    log('first write -> next_message: ' + J(w1.nextMessage));
    const payload1 = parseText(w1.nextMessage.content[0]);
    const replay = { ...write, id: 'call_shape_update_2' };
    const w2 = await executeToolCalls(client, [replay], { profile: 'tester_update', approvals: [replay.id] });
    log('retry with SAME idempotencyKey -> next_message: ' + J(w2.nextMessage));
    const payload2 = parseText(w2.nextMessage.content[0]);
    const ok = payload1.idempotentReplay === false && payload2.idempotentReplay === true && payload1.tcId === payload2.tcId;
    log(`assertions: firstReplayFlag=${payload1.idempotentReplay} retryReplayFlag=${payload2.idempotentReplay} sameUpdatedAt=${payload1.updatedAt === payload2.updatedAt} ok=${ok}`);
    if (!ok) throw new Error('idempotency assertion failed');
  });
  log('');
  log('RESULT: outputs paginated/truncated with readable TC ids; writes require idempotencyKey and replay safely; fail without note rejected with NOTE_REQUIRED.');
  writeEvidence('g3-tool-shaping.log', lines.join('\n'));
}

// ---------- 4. G3 #7 PE11: tool_choice auto/none + strict tool use on restrictive models ----------
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[tool-choice] ' + s);
  };
  log('== G3 #7 (PE 11 / Claude docs) — tool_choice auto (or none) + strict tool use ==');
  log('policy file: tool-mcp/config/model-tool-policy.json');
  log('');

  const reqOpus = buildModelRequest({ model: 'claude-opus-5-5', profile: 'bug_status', messages: [{ role: 'user', content: 'What is BUG-001 status?' }] });
  log('claude-opus-5-5 with tools -> ' + J({ model: reqOpus.model, tool_choice: reqOpus.tool_choice, metadata: reqOpus.metadata, tools: (reqOpus.tools || []).map((t) => ({ name: t.name, strict: t.strict, additionalProperties: t.input_schema?.additionalProperties })) }));

  const reqSonnetNoTools = buildModelRequest({ model: 'claude-sonnet-5-5', tools: [], messages: [{ role: 'user', content: 'Explain what MCP is.' }] });
  log('claude-sonnet-5-5 without tools -> ' + J({ model: reqSonnetNoTools.model, tool_choice: reqSonnetNoTools.tool_choice, metadata: reqSonnetNoTools.metadata, tools: reqSonnetNoTools.tools || [] }));

  let forcedAnyError = null;
  try {
    buildModelRequest({ model: 'claude-sonnet-5-5', profile: 'bug_status', toolChoicePreference: { type: 'any' } });
  } catch (e) {
    forcedAnyError = e.message;
  }
  let forcedNamedError = null;
  try {
    buildModelRequest({ model: 'claude-opus-5-5', profile: 'bug_status', toolChoicePreference: { type: 'tool', name: 'lookup_issue_status' } });
  } catch (e) {
    forcedNamedError = e.message;
  }
  log('forcing tool_choice any on claude-sonnet-5-5 -> rejected: ' + forcedAnyError);
  log('forcing named tool on claude-opus-5-5 -> rejected: ' + forcedNamedError);
  const ok =
    reqOpus.tool_choice.type === 'auto' &&
    reqSonnetNoTools.tool_choice.type === 'none' &&
    (reqOpus.tools || []).every((t) => t.strict === true && t.input_schema.additionalProperties === false) &&
    /FORCED_TOOL_CHOICE_UNSUPPORTED/.test(forcedAnyError || '') &&
    /FORCED_TOOL_CHOICE_UNSUPPORTED/.test(forcedNamedError || '');
  log(`assertions: opusAuto=${reqOpus.tool_choice.type} nothingNeededNone=${reqSonnetNoTools.tool_choice.type} strictTools=${(reqOpus.tools || []).every((t) => t.strict === true)} strictSchema=${(reqOpus.tools || []).every((t) => t.input_schema.additionalProperties === false)} forcedRejected=${Boolean(forcedAnyError && forcedNamedError)} ok=${ok}`);
  if (!ok) throw new Error('tool choice policy assertion failed');
  log('RESULT: auto with tools, none when no tools; strict tool use enabled; forced tool choice rejected with actionable policy error on Claude Opus 5.5 / Sonnet 5.5.');
  writeEvidence('g3-tool-choice.log', lines.join('\n'));
}
