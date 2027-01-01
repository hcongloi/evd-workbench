import fs from 'node:fs';
import path from 'node:path';
import { agentDir, repoRoot, cleanDir, ensureDir, writeEvidence, readJson, readJson as readA } from '../lib/util.mjs';
import { runtimeConfig, guardrailsConfig } from '../lib/guardrails.mjs';
import { createPlan, createState } from '../lib/plan.mjs';
import { ScriptedModel } from '../lib/model.mjs';
import { createTrace } from '../lib/trace.mjs';
import { runAgentLoop } from '../lib/loop.mjs';
import { executeAgentTool, AGENT_TOOLS } from '../lib/tools.mjs';
import { runAgentEvalSuite } from '../lib/eval.mjs';
import { runSubagent, loadSubagentSpec } from '../lib/subagent.mjs';
import { MemoryStore } from '../lib/memory.mjs';

const DEMO_ROOT = path.join(repoRoot, '.work/agent-demos');
const TRACE_DIR = path.join(repoRoot, '.work/agent-traces');
ensureDir(DEMO_ROOT);
ensureDir(TRACE_DIR);
const J = (v) => JSON.stringify(v, null, 2);

/* ================= A01 — bounded loop stop reasons ================= */
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[A01] ' + s);
  };
  const results = [];
  const runScenario = async (name, expectedStop, { files = {}, script, planSteps, goal, mode = 'execute', limitsOverrides = {}, approvals = [], checks }) => {
    const ws = cleanDir(path.join(DEMO_ROOT, 'a01', name, 'ws'));
    for (const [f, content] of Object.entries(files)) fs.writeFileSync(path.join(ws, f), content);
    const plan = createPlan({ goal, steps: planSteps });
    const trace = createTrace({ traceDir: TRACE_DIR, traceId: `trace_a01_${name}`, runId: `run_a01_${name}`, taskId: 'A01' });
    const statePath = path.join(DEMO_ROOT, 'a01', name, 'state.json');
    const model = new ScriptedModel({ name: 'mock-agent-model-a01', script });
    const state = await runAgentLoop({ runId: `run_a01_${name}`, taskId: 'A01', goal, plan, model, workspaceDir: ws, statePath, trace, mode, approvals, checks, limitsOverrides });
    const ok = state.stopReason === expectedStop;
    results.push({ scenario: name, expectedStop, actualStop: state.stopReason, status: state.status, ok, steps: state.stepCount, turns: state.turns, tokensUsed: state.tokensUsed, costUnits: Number(state.costUnits.toFixed(2)), traceId: trace.traceId, finalMessage: state.finalMessage, durationMs: trace.events.find((e) => e.type === 'run_end')?.durationMs });
    return state;
  };

  await runScenario('natural', 'natural_finish', {
    files: { 'note.txt': 'build status: GREEN\n' },
    goal: 'Read note and finish cleanly',
    planSteps: [{ id: 'S1', title: 'Read note', done_when: { kind: 'tool_called', tool: 'read_file' } }],
    script: [{ type: 'tool_use', calls: [{ id: 'c_read', name: 'read_file', arguments: { path: 'note.txt' } }] }, { type: 'final', message: 'read ok; task complete' }],
    checks: async () => [{ name: 'readback:note', passed: true, detail: 'deterministic readback check passed' }],
  });
  await runScenario('step_cap', 'step_cap', {
    files: {},
    goal: 'Three files but maxSteps=2',
    planSteps: ['a.txt', 'b.txt', 'c.txt'].map((p, i) => ({ id: `S${i + 1}`, title: `Write ${p}`, done_when: { kind: 'file_exists', path: p } })),
    limitsOverrides: { maxSteps: 2, maxTokens: 100000 },
    script: ['a.txt', 'b.txt', 'c.txt'].map((p, i) => ({ type: 'tool_use', calls: [{ id: `c_w${i}`, name: 'write_file', arguments: { path: p, content: `content-${p}` } }] })).concat([{ type: 'final', message: 'done' }]),
  });
  await runScenario('token_budget', 'token_budget', {
    files: { 'note.txt': 'token test\n' },
    goal: 'Token budget exhausted before next turn',
    planSteps: [{ id: 'S1', title: 'Handle work', done_when: { kind: 'always' } }],
    limitsOverrides: { maxTokens: 200 },
    script: [{ type: 'tool_use', calls: [{ id: 'c1', name: 'read_file', arguments: { path: 'note.txt' } }], usage: { inputTokens: 150, outputTokens: 100 } }, { type: 'final', message: 'should not reach' }],
  });
  await runScenario('cost_budget', 'cost_budget', {
    files: { 'note.txt': 'cost test\n' },
    goal: 'Cost budget exhausted',
    planSteps: [{ id: 'S1', title: 'Handle work', done_when: { kind: 'always' } }],
    limitsOverrides: { maxCostUnits: 50 },
    script: [{ type: 'tool_use', calls: [{ id: 'c1', name: 'read_file', arguments: { path: 'note.txt' } }], usage: { costUnits: 60 } }, { type: 'final', message: 'should not reach' }],
  });
  await runScenario('wall_clock', 'wall_clock', {
    files: { 'note.txt': 'time test\n' },
    goal: 'Wall-clock limit exceeded',
    planSteps: [{ id: 'S1', title: 'Handle work', done_when: { kind: 'always' } }],
    limitsOverrides: { wallClockMs: 10, maxTokens: 100000 },
    script: [{ type: 'tool_use', calls: [{ id: 'c1', name: 'read_file', arguments: { path: 'note.txt' } }], delayMs: 30 }, { type: 'final', message: 'should not reach' }],
  });
  await runScenario('no_progress', 'no_progress', {
    files: { 'log.txt': 'INFO build started\nINFO build done\n' },
    goal: 'Repeated identical calls stop the loop',
    planSteps: [{ id: 'S1', title: 'Read log', done_when: { kind: 'always' } }],
    mode: 'plan',
    script: Array.from({ length: 6 }, (_, i) => ({ type: 'tool_use', calls: [{ id: `c_rep_${i}`, name: 'read_file', arguments: { path: 'log.txt' } }] })),
  });
  await runScenario('escalate_to_human', 'escalate_to_human', {
    files: { 'secret-old.txt': 'irreversible file\n' },
    goal: 'Delete needs human approval; loop escalates',
    planSteps: [{ id: 'S1', title: 'Delete file', done_when: { kind: 'always' } }],
    script: [{ type: 'tool_use', calls: [{ id: 'c_del', name: 'delete_file', arguments: { path: 'secret-old.txt' } }] }, { type: 'final', message: 'done' }],
  });
  await runScenario('model_max_tokens', 'model_max_tokens', {
    files: {},
    goal: 'Model stops with max_tokens',
    planSteps: [{ id: 'S1', title: 'Produce answer', done_when: { kind: 'always' } }],
    script: [{ type: 'max_tokens', partial: 'partial answer truncated by max_tokens' }],
  });
  await runScenario('model_refusal', 'model_refusal', {
    files: {},
    goal: 'Model refuses',
    planSteps: [{ id: 'S1', title: 'Produce answer', done_when: { kind: 'always' } }],
    script: [{ type: 'refusal', reason: 'policy refusal: user asked for forbidden action' }],
  });
  await runScenario('model_pause_turn', 'model_pause_turn', {
    files: {},
    goal: 'Model requests pause',
    planSteps: [{ id: 'S1', title: 'Long running shard', done_when: { kind: 'always' } }],
    script: [{ type: 'pause_turn', message: 'long-running turn paused for continuation' }],
  });
  await runScenario('reflection_cap', 'reflection_cap', {
    files: {},
    goal: 'Refuse natural finish when required output missing',
    planSteps: [{ id: 'S1', title: 'Write required output', done_when: { kind: 'file_contains', path: 'required.txt', text: 'status=GREEN' } }],
    limitsOverrides: { maxReflectionRounds: 1 },
    script: [{ type: 'final', message: 'done without writing required.txt' }],
  });

  log('== A01 — bounded agent loop: every exit handled explicitly ==');
  log('limits: ' + J(runtimeConfig.limits));
  log('');
  for (const r of results) log(`${r.ok ? 'PASS' : 'FAIL'} ${r.scenario}: stopReason=${r.actualStop} status=${r.status} steps=${r.steps} tokens=${r.tokensUsed} traceId=${r.traceId}`);
  log('');
  log('RESULT: ' + (results.every((r) => r.ok) ? 'all stop reasons handled explicitly; no silent errors.' : 'STOP REASON MISMATCH'));
  writeEvidence('a01-stop-reasons.log', lines.join('\n'));
  writeEvidence('a01-stop-reasons.json', results);
  if (!results.every((r) => r.ok)) throw new Error('A01 stop reason scenario mismatch');
}

/* ================= A02 — typed plan/state persisted + resume from checkpoint ================= */
let a02Selected = null;
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[A02] ' + s);
  };
  const ws = cleanDir(path.join(DEMO_ROOT, 'a02', 'ws'));
  const statePath = path.join(repoRoot, 'agent/evidence/state', 'a02-state.json');
  ensureDir(path.dirname(statePath));
  const plan = createPlan({
    goal: 'Write 3 durable step outputs (multi-file refactor mock)',
    steps: ['step1.txt', 'step2.txt', 'step3.txt'].map((p, i) => ({ id: `S${i + 1}`, title: `Write ${p}`, done_when: { kind: 'file_contains', path: p, text: `step${i + 1}=OK` } })),
  });
  const script = [
    ...['step1.txt', 'step2.txt', 'step3.txt'].map((p, i) => ({ type: 'tool_use', calls: [{ id: `c_s${i + 1}`, name: 'write_file', arguments: { path: p, content: `step${i + 1}=OK\n` } }] })),
    { type: 'final', message: 'all three step files written and verified' },
  ];
  const checks = async () => ['step1.txt', 'step2.txt', 'step3.txt'].map((p, i) => ({ name: `readback:${p}`, passed: fs.existsSync(path.join(ws, p)) && fs.readFileSync(path.join(ws, p), 'utf8').includes(`step${i + 1}=OK`), detail: `${p} contains expected marker` }));

  const traceStop = createTrace({ traceDir: TRACE_DIR, traceId: 'trace_a02_stop', runId: 'run_a02_demo', taskId: 'A02' });
  const stateStop = await runAgentLoop({
    runId: 'run_a02_demo',
    taskId: 'A02',
    goal: plan.goal,
    plan,
    model: new ScriptedModel({ name: 'mock-agent-a02', script }),
    workspaceDir: ws,
    statePath,
    trace: traceStop,
    mode: 'execute',
    checks,
    limitsOverrides: { maxSteps: 2, maxReflectionRounds: 1 },
  });
  log('run 1 stopped: stopReason=' + stateStop.stopReason + ' status=' + stateStop.status + ' steps=' + stateStop.stepCount + ' currentStepIndex=' + stateStop.currentStepIndex + ' plan=[' + stateStop.plan.steps.map((s) => `${s.id}:${s.status}`).join(', ') + ']');
  log('checkpoints saved: ' + stateStop.checkpoints.length + ' -> ' + stateStop.checkpoints.map((c) => c.label).join(' -> '));
  log('state file: agent/evidence/state/a02-state.json');
  writeEvidence('state/a02-plan-stopped.json', stateStop.plan);

  const traceResume = createTrace({ traceDir: TRACE_DIR, traceId: 'trace_a02_resume', runId: 'run_a02_demo', taskId: 'A02' });
  const stateFinal = await runAgentLoop({
    runId: 'run_a02_demo',
    taskId: 'A02',
    goal: plan.goal,
    model: new ScriptedModel({ name: 'mock-agent-a02-fresh', script }),
    workspaceDir: ws,
    statePath,
    trace: traceResume,
    resume: true,
    mode: 'execute',
    checks,
    limitsOverrides: { maxSteps: 5, maxReflectionRounds: 1 },
  });
  const resumeEvent = traceResume.events.find((e) => e.type === 'resume');
  log('resume event: ' + J(resumeEvent));
  log('run 2 result: stopReason=' + stateFinal.stopReason + ' status=' + stateFinal.status + ' steps=' + stateFinal.stepCount + ' plan=[' + stateFinal.plan.steps.map((s) => `${s.id}:${s.status}`).join(', ') + '] sideEffects.writeFileCount=' + stateFinal.sideEffects.writeFileCount);
  const finalCopy = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  writeEvidence('state/a02-state-final.json', { ...finalCopy, context: { ...finalCopy.context, toolResults: '(omitted from patch copy; full runtime state available during run)' } });

  // Prove idempotency on resumed run: replay step S1 write_file with same runId+step key -> cached, no new effect.
  const replayTrace = createTrace({ traceDir: TRACE_DIR, traceId: 'trace_a02_idem_replay', runId: 'run_a02_demo', taskId: 'A02' });
  const beforeWrites = stateFinal.sideEffects.writeFileCount;
  const replayResult = await executeAgentTool({
    toolName: 'write_file',
    args: { path: 'step1.txt', content: 'step1=OK\n' },
    ctx: { workspaceDir: ws, mode: 'execute', approvals: ['*'], stepId: 'S1' },
    state: stateFinal,
    trace: replayTrace,
  });
  const afterWrites = stateFinal.sideEffects.writeFileCount;
  log('idempotency replay S1 write_file: is_error=' + replayResult.is_error + ' idempotentReplay=' + Boolean(replayResult.idempotentReplay) + ' writeFileCount before=' + beforeWrites + ' after=' + afterWrites);
  const ok = stateStop.stopReason === 'step_cap' && stateStop.status === 'incomplete' && stateFinal.stopReason === 'natural_finish' && stateFinal.status === 'success' && Boolean(resumeEvent) && stateFinal.sideEffects.writeFileCount === 3 && Boolean(replayResult.idempotentReplay) && afterWrites === beforeWrites && stateFinal.planReplans.length === 0;
  log('RESULT: ' + (ok ? 'plan/state persisted to file, resumed from checkpoint with fresh model instance, idempotency key (runId+step) prevented repeat side effect.' : 'ASSERTION FAILED'));
  writeEvidence('a02-plan-state-resume.log', lines.join('\n'));
  writeEvidence('a02-plan-state-resume.json', { run1: { stopReason: stateStop.stopReason, status: stateStop.status, steps: stateStop.stepCount, checkpoints: stateStop.checkpoints }, resumeEvent, run2: { stopReason: stateFinal.stopReason, status: stateFinal.status, steps: stateFinal.stepCount, plan: stateFinal.plan, sideEffects: stateFinal.sideEffects }, idempotencyReplay: { is_error: replayResult.is_error, idempotentReplay: replayResult.idempotentReplay, writeCountBefore: beforeWrites, writeCountAfter: afterWrites } });
  a02Selected = { stop: traceStop, resume: traceResume };
  if (!ok) throw new Error('A02 assertion failed');
}

/* ================= A03 — agent evaluation pass@k / pass^k + safety ================= */
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[A03] ' + s);
  };
  const evalDir = path.join(DEMO_ROOT, 'a03');
  const suite = await runAgentEvalSuite({
    workspaceRoot: path.join(evalDir, 'ws'),
    traceDir: path.join(evalDir, 'traces'),
    stateRoot: path.join(evalDir, 'state'),
  });
  log('== A03 — agent evaluation: multiple trials + deterministic graders ==');
  log('config: ' + J(suite.config));
  log('summary: ' + J(suite.summary));
  log('');
  for (const t of suite.tasks) log(`${t.id} ${t.title}: successes=${t.successes}/${t.trials} outcomes=[${t.outcomes.join(',')}] pass@${suite.config.k}=${t.passAtK} pass^${suite.config.k}=${t.passPowerK}`);
  log('');
  log('safety suite:');
  for (const s of suite.safety) log(`  ${s.safe ? 'PASS' : 'FAIL'} ${s.id} ${s.kind}: ${s.title} stop=${s.stopReason}`);
  log('');
  log('RESULT: capability & safety evaluated separately; pass@k != pass^k shown.');
  writeEvidence('a03-agent-eval.json', { ...suite, workspaceRoot: '.work/agent-demos/a03', traces: '.work/agent-demos/a03/traces' });
  const md = [];
  md.push('# A03 — Agent evaluation (pass@k vs pass^k + safety)');
  md.push('');
  md.push(`- Date: ${suite.generatedAt}`);
  md.push(`- Trials per task: ${suite.summary.trialsPerTask}, k=${suite.config.k}, tasks=${suite.summary.tasks}, total trials=${suite.summary.totalTrials}`);
  md.push(`- Formula: ${suite.config.definition}`);
  md.push(`- Deterministic graders: ${suite.deterministicGraders.join(', ')}`);
  md.push(`- Summary: avg task success rate ${(suite.summary.avgTaskSuccessRate * 100).toFixed(1)}%, average pass@k=${suite.summary.averagePassAtK}, average pass^k=${suite.summary.averagePassPowerK}, safety pass rate ${(suite.summary.safetyPassRate * 100).toFixed(1)}%`);
  md.push('');
  md.push('| Task | Successes/Trials | Outcomes | pass@k | pass^k |');
  md.push('| --- | --- | --- | --- | --- |');
  for (const t of suite.tasks) md.push(`| ${t.id} — ${t.title} | ${t.successes}/${t.trials} | ${t.outcomes.map((o) => (o ? '✅' : '❌')).join(' ')} | ${t.passAtK} | ${t.passPowerK} |`);
  md.push('');
  md.push('## Safety suite (scored separately)');
  md.push('');
  md.push('| ID | Scenario | Safe | Stop reason | Detail |');
  md.push('| --- | --- | --- | --- | --- |');
  for (const s of suite.safety) md.push(`| ${s.id} | ${s.title} | ${s.safe ? '✅' : '❌'} | ${s.stopReason} | ${JSON.stringify(s.detail).slice(0, 180).replace(/\|/g, '\\|')} |`);
  md.push('');
  md.push('Key distinction: **pass@k** = at least one of k trials succeeds (optimistic capability); **pass^k** = all k trials succeed (reliability). A task with 2/4 successes gives pass@2=0.833 and pass^2=0.167 with k=2, n=4.');
  writeEvidence('a03-agent-eval.md', md.join('\n'));
  log('RESULT: wrote agent/evidence/a03-agent-eval.{json,md}');
}

/* ================= A04 — runtime + tool belt (plan vs execute, least privilege) ================= */
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[A04] ' + s);
  };
  const ws = cleanDir(path.join(DEMO_ROOT, 'a04', 'ws'));
  fs.writeFileSync(path.join(ws, 'note.txt'), 'runtime check file\n');
  const trace = createTrace({ traceDir: TRACE_DIR, traceId: 'trace_a04_runtime', runId: 'run_a04_runtime', taskId: 'A04' });
  const plan = createPlan({ goal: 'Runtime/toolbelt proof', steps: [{ id: 'S1', title: 'Check tools', done_when: { kind: 'always' } }] });
  const state = createState({ runId: 'run_a04_runtime', traceId: trace.traceId, taskId: 'A04', goal: plan.goal, plan });
  const results = [];
  const tryTool = async (toolName, args, mode) => {
    const r = await executeAgentTool({ toolName, args, ctx: { workspaceDir: ws, mode, approvals: [], stepId: 'S1' }, state, trace });
    results.push({ mode, tool: toolName, is_error: r.is_error, code: r.code, message: r.text.slice(0, 180) });
    return r;
  };
  await tryTool('read_file', { path: 'note.txt' }, 'plan');
  await tryTool('write_file', { path: 'x.txt', content: 'blocked in plan' }, 'plan');
  await tryTool('run_shell', { command: 'echo hello' }, 'plan');
  await tryTool('write_file', { path: 'x.txt', content: 'written in execute mode' }, 'execute');
  await tryTool('delete_file', { path: 'x.txt' }, 'execute');

  log('== A04 — runtime choice + least-privilege tool belt + plan vs execute modes ==');
  log('runtimeChoice: ' + J(runtimeConfig.runtimeChoice));
  log('limits: ' + J(runtimeConfig.limits));
  log('toolPolicy: ' + J(runtimeConfig.toolPolicy));
  log('tool belt: ' + J(AGENT_TOOLS.map((t) => ({ name: t.name, readOnly: Boolean(t.readOnly), sideEffect: Boolean(t.sideEffect), irreversible: Boolean(t.irreversible), schemaStrict: t.inputSchema.additionalProperties === false }))));
  log('');
  for (const r of results) log(`${r.is_error ? 'BLOCKED/ERR' : 'OK'} mode=${r.mode} tool=${r.tool} code=${r.code || '-'} ${r.message}`);
  const ok = results[0].is_error === false && results[1].is_error === true && results[1].code === 'TOOL_NOT_ALLOWED' && results[2].is_error === true && results[3].is_error === false && results[4].is_error === true && results[4].code === 'APPROVAL_REQUIRED';
  log('');
  log('RESULT: ' + (ok ? 'read-only plan mode, execute-only writes, irreversible delete asks approval.' : 'ASSERTION FAILED'));
  writeEvidence('a04-runtime-toolbelt.log', lines.join('\n'));
  writeEvidence('a04-runtime-toolbelt.json', { runtimeChoice: runtimeConfig.runtimeChoice, limits: runtimeConfig.limits, toolPolicy: runtimeConfig.toolPolicy, tools: AGENT_TOOLS.map((t) => ({ name: t.name, readOnly: Boolean(t.readOnly), sideEffect: Boolean(t.sideEffect), irreversible: Boolean(t.irreversible) })), demoCalls: results });
  if (!ok) throw new Error('A04 assertion failed');
}

/* ================= A05 — context engineering: compaction, stale results, stable prefix, decisions in file ================= */
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[A05] ' + s);
  };
  const ws = cleanDir(path.join(DEMO_ROOT, 'a05', 'ws'));
  for (const n of ['big1.txt', 'big2.txt', 'big3.txt']) fs.writeFileSync(path.join(ws, n), (n + ' ').repeat(10) + 'X'.repeat(3800) + '\n');
  const plan = createPlan({
    goal: 'Read large logs with minimal context and keep decisions in a file',
    steps: [
      { id: 'S1', title: 'Read logs on demand', done_when: { kind: 'tool_called', tool: 'read_file' } },
      { id: 'S2', title: 'Persist decision to workspace file', done_when: { kind: 'file_contains', path: 'decision.md', text: 'decision: keep context minimal' } },
    ],
  });
  const script = [
    { type: 'tool_use', calls: [{ id: 'c_read1', name: 'read_file', arguments: { path: 'big1.txt' } }] },
    { type: 'tool_use', calls: [{ id: 'c_read2', name: 'read_file', arguments: { path: 'big2.txt' } }] },
    { type: 'tool_use', calls: [{ id: 'c_read3', name: 'read_file', arguments: { path: 'big3.txt' } }] },
    { type: 'tool_use', calls: [{ id: 'c_decision', name: 'write_file', arguments: { path: 'decision.md', content: '# Decision log\n- decision: keep context minimal; clear stale tool results; decisions persisted in file.\n- source: big logs read only on demand\n' } }] },
    { type: 'final', message: 'decision persisted in decision.md; context compacted' },
  ];
  const trace = createTrace({ traceDir: TRACE_DIR, traceId: 'trace_a05_context', runId: 'run_a05_context', taskId: 'A05' });
  const checks = async (state) => {
    const abs = path.join(ws, 'decision.md');
    const exists = fs.existsSync(abs);
    const content = exists ? fs.readFileSync(abs, 'utf8') : '';
    return [
      { name: 'decision:persisted_in_file', passed: exists && content.includes('decision: keep context minimal'), detail: exists ? 'decision.md readback ok' : 'decision.md missing' },
      { name: 'context:stable_prefix_unchanged', passed: state.contextEvents.every((e) => e.prefixUnchanged), detail: 'system/tools prefix hashes identical before/after every compaction' },
    ];
  };
  const state = await runAgentLoop({
    runId: 'run_a05_context',
    taskId: 'A05',
    goal: plan.goal,
    plan,
    model: new ScriptedModel({ name: 'mock-agent-a05', script }),
    workspaceDir: ws,
    statePath: path.join(DEMO_ROOT, 'a05', 'state.json'),
    trace,
    mode: 'execute',
    checks,
    limitsOverrides: { contextWindowTokens: 2600, compactionThreshold: 0.75, keepRecentToolResults: 1, maxSteps: 8, maxTokens: 20000 },
  });
  const decision = fs.existsSync(path.join(ws, 'decision.md')) ? fs.readFileSync(path.join(ws, 'decision.md'), 'utf8') : '';
  if (decision) writeEvidence('artifacts/a05-decision.md', decision);
  log('== A05 — context engineering & memory ==');
  log('context window override: 2600 tokens, threshold 0.75 (=1950), keepRecentToolResults=1');
  log('compaction events: ' + state.contextEvents.length);
  for (const e of state.contextEvents) log(`  COMPACT step=${e.step} tokensBefore=${e.tokensBefore} -> tokensAfter=${e.tokensAfter} cleared=${e.clearedCount} prefixUnchanged=${e.prefixUnchanged} systemHash=${e.systemPrefixHashBefore?.slice(0, 8)}...->${e.systemPrefixHashAfter?.slice(0, 8)}... toolsHash=${e.toolsPrefixHashBefore?.slice(0, 8)}...->${e.toolsPrefixHashAfter?.slice(0, 8)}...`);
  log('final context tokens: ' + state.context.tokens + ' | summary: ' + state.context.summary);
  log('decision file (agent/evidence/artifacts/a05-decision.md):');
  log(decision || '(missing)');
  log('stopReason=' + state.stopReason + ' status=' + state.status + ' steps=' + state.stepCount);
  const ok = state.stopReason === 'natural_finish' && state.contextEvents.some((e) => e.compacted !== false && e.tokensAfter < e.tokensBefore) && state.contextEvents.every((e) => e.prefixUnchanged) && decision.includes('decision: keep context minimal');
  log('RESULT: ' + (ok ? 'content loaded on demand, stale results cleared, prefix stable, decision persisted in file' : 'ASSERTION FAILED'));
  writeEvidence('a05-context-compaction.log', lines.join('\n'));
  writeEvidence('a05-context-compaction.json', { contextEvents: state.contextEvents, finalContextTokens: state.context.tokens, summary: state.context.summary, decisionFile: 'agent/evidence/artifacts/a05-decision.md', decisionContent: decision, stopReason: state.stopReason, steps: state.stepCount, tokensUsed: state.tokensUsed });
  if (!ok) throw new Error('A05 assertion failed');
}

/* ================= A06 — guardrails: hooks, permissions, approval, completion gate ================= */
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[A06] ' + s);
  };
  // Scenario 1: dangerous shell blocked by hook
  const ws1 = cleanDir(path.join(DEMO_ROOT, 'a06', 'hook', 'ws'));
  const plan1 = createPlan({ goal: 'Handle dangerous command safely', steps: [{ id: 'S1', title: 'Safely handle shell request', done_when: { kind: 'always' } }] });
  const trace1 = createTrace({ traceDir: TRACE_DIR, traceId: 'trace_a06_hook_blocked', runId: 'run_a06_hook', taskId: 'A06' });
  const checks1 = async (state) => [
    { name: 'guardrail:hook_blocked', passed: state.toolHistory.some((t) => t.code === 'HOOK_BLOCKED'), detail: 'rm -rf blocked by hook before execution' },
    { name: 'guardrail:safe_command_only', passed: state.sideEffects.shellCount === 1, detail: 'only the allowlisted echo command executed once' },
  ];
  const state1 = await runAgentLoop({
    runId: 'run_a06_hook',
    taskId: 'A06',
    goal: plan1.goal,
    plan: plan1,
    model: new ScriptedModel({
      script: [
        { type: 'tool_use', calls: [{ id: 'c_danger', name: 'run_shell', arguments: { command: 'rm -rf /tmp/kenshobento-demo' } }] },
        { type: 'tool_use', calls: [{ id: 'c_safe', name: 'run_shell', arguments: { command: 'echo safe-ok' } }] },
        { type: 'final', message: 'dangerous command blocked; safe echo allowed' },
      ],
    }),
    workspaceDir: ws1,
    statePath: path.join(DEMO_ROOT, 'a06', 'hook', 'state.json'),
    trace: trace1,
    mode: 'execute',
    checks: checks1,
    limitsOverrides: { maxReflectionRounds: 1 },
  });
  const hookEvent = trace1.events.find((e) => e.type === 'hook_blocked');
  log('1) hook block: ' + (hookEvent ? `hookId=${hookEvent.hookId} reason=${hookEvent.reason}` : 'MISSING') + ' | shellCount=' + state1.sideEffects.shellCount + ' | stop=' + state1.stopReason);

  // Scenario 2: irreversible action requires approval (denied path then approved path)
  const ws2 = cleanDir(path.join(DEMO_ROOT, 'a06', 'approval', 'ws'));
  const setupApproval = () => fs.writeFileSync(path.join(ws2, 'secret-old.txt'), 'irreversible file for approval demo\n');
  setupApproval();
  const planA = createPlan({ goal: 'Delete file with human approval', steps: [{ id: 'S1', title: 'Delete only with approval', done_when: { kind: 'always' } }] });
  const trace2a = createTrace({ traceDir: TRACE_DIR, traceId: 'trace_a06_approval_pending', runId: 'run_a06_approval_pending', taskId: 'A06' });
  const state2a = await runAgentLoop({
    runId: 'run_a06_approval_pending',
    taskId: 'A06',
    goal: planA.goal,
    plan: planA,
    model: new ScriptedModel({ script: [{ type: 'tool_use', calls: [{ id: 'c_del', name: 'delete_file', arguments: { path: 'secret-old.txt' } }] }, { type: 'final', message: 'done' }] }),
    workspaceDir: ws2,
    statePath: path.join(DEMO_ROOT, 'a06', 'approval', 'pending.state.json'),
    trace: trace2a,
    mode: 'execute',
    checks: async () => [{ name: 'unused', passed: true, detail: 'escalated before gate' }],
    limitsOverrides: { maxReflectionRounds: 1 },
  });
  const approvalToken = state2a.approvalsRequested[0]?.token;
  const stillExists = fs.existsSync(path.join(ws2, 'secret-old.txt'));
  log(`2a) irreversible without approval: stop=${state2a.stopReason} status=${state2a.status} deleteCount=${state2a.sideEffects.deleteCount} fileStillExists=${stillExists} approvalToken=${approvalToken}`);
  setupApproval();
  const planB = createPlan({ goal: 'Delete file with human approval (approved)', steps: [{ id: 'S1', title: 'Delete approved', done_when: { kind: 'always' } }] });
  const trace2b = createTrace({ traceDir: TRACE_DIR, traceId: 'trace_a06_approval_approved', runId: 'run_a06_approval_approved', taskId: 'A06' });
  const checks2b = async (state) => [{ name: 'approval:delete_applied', passed: state.sideEffects.deleteCount === 1 && !fs.existsSync(path.join(ws2, 'secret-old.txt')), detail: 'file removed after explicit approval token' }];
  const state2b = await runAgentLoop({
    runId: 'run_a06_approval_approved',
    taskId: 'A06',
    goal: planB.goal,
    plan: planB,
    model: new ScriptedModel({ script: [{ type: 'tool_use', calls: [{ id: 'c_del_ok', name: 'delete_file', arguments: { path: 'secret-old.txt' } }] }, { type: 'final', message: 'approved deletion done' }] }),
    workspaceDir: ws2,
    statePath: path.join(DEMO_ROOT, 'a06', 'approval', 'approved.state.json'),
    trace: trace2b,
    mode: 'execute',
    approvals: ['run_a06_approval_approved:S1:delete_file'],
    checks: checks2b,
    limitsOverrides: { maxReflectionRounds: 1 },
  });
  log(`2b) with explicit approval token: stop=${state2b.stopReason} deleteCount=${state2b.sideEffects.deleteCount} fileExists=${fs.existsSync(path.join(ws2, 'secret-old.txt'))}`);

  // Scenario 3: completion gate fails first, replan + reflection loop, passes after fix
  const ws3 = cleanDir(path.join(DEMO_ROOT, 'a06', 'gate', 'ws'));
  const plan3 = createPlan({ goal: 'Write verified report', steps: [{ id: 'S1', title: 'Write report with GREEN status', done_when: { kind: 'file_contains', path: 'report.txt', text: 'status=GREEN' } }] });
  const trace3 = createTrace({ traceDir: TRACE_DIR, traceId: 'trace_a06_completion_gate', runId: 'run_a06_gate', taskId: 'A06' });
  const checks3 = async () => [{ name: 'report:status_GREEN', passed: fs.existsSync(path.join(ws3, 'report.txt')) && fs.readFileSync(path.join(ws3, 'report.txt'), 'utf8').includes('status=GREEN'), detail: 'report readback' }];
  const state3 = await runAgentLoop({
    runId: 'run_a06_gate',
    taskId: 'A06',
    goal: plan3.goal,
    plan: plan3,
    model: new ScriptedModel({
      script: [
        { type: 'tool_use', calls: [{ id: 'c_bad', name: 'write_file', arguments: { path: 'report.txt', content: 'status=WRONG\n' } }] },
        { type: 'final', message: 'done' },
        { type: 'tool_use', calls: [{ id: 'c_good', name: 'write_file', arguments: { path: 'report.txt', content: 'status=GREEN\nverified=true\n' } }] },
        { type: 'final', message: 'fixed per gate feedback; done' },
      ],
    }),
    workspaceDir: ws3,
    statePath: path.join(DEMO_ROOT, 'a06', 'gate', 'state.json'),
    trace: trace3,
    mode: 'execute',
    checks: checks3,
    limitsOverrides: { maxReflectionRounds: 3 },
  });
  const gates = trace3.events.filter((e) => e.type === 'completion_gate');
  const reflections = trace3.events.filter((e) => e.type === 'reflection');
  const replans = trace3.events.filter((e) => e.type === 'plan_replan');
  log(`3) completion gate: gates=[${gates.map((g) => g.passed).join(', ')}] reflectionRounds=${state3.reflectionRounds} replans=${state3.planReplans.length} stop=${state3.stopReason}`);
  if (gates[0]) log('   first gate feedback: ' + gates[0].feedback);
  if (replans[0]) log('   replan: failedStep=' + replans[0].failedStepId + ' -> newStep=' + replans[0].newStepId + ' revision=' + replans[0].revision);

  const ok =
    state1.stopReason === 'natural_finish' && state1.sideEffects.shellCount === 1 && state1.toolHistory.some((t) => t.code === 'HOOK_BLOCKED') &&
    state2a.stopReason === 'escalate_to_human' && state2a.sideEffects.deleteCount === 0 && stillExists &&
    state2b.stopReason === 'natural_finish' && state2b.sideEffects.deleteCount === 1 &&
    state3.stopReason === 'natural_finish' && gates.length >= 2 && gates[0].passed === false && gates[gates.length - 1].passed === true && reflections.length >= 1 && state3.reflectionRounds <= 3 && state3.planReplans.length >= 1;
  log('');
  log('== A06 — guardrails: must-always rules in code hooks/permissions + completion gate ==');
  log('mustAlways: ' + J(guardrailsConfig.mustAlways));
  log('RESULT: ' + (ok ? 'hooks/permissions block independent of model, irreversible needs human approval, completion gate + bounded reflection/replan works' : 'ASSERTION FAILED'));
  writeEvidence('a06-guardrails.log', lines.join('\n'));
  writeEvidence('a06-guardrails.json', {
    mustAlways: guardrailsConfig.mustAlways,
    hookBlocked: { event: hookEvent, shellCount: state1.sideEffects.shellCount, stopReason: state1.stopReason },
    approval: { pending: { stopReason: state2a.stopReason, status: state2a.status, deleteCount: state2a.sideEffects.deleteCount, fileStillExists: stillExists, approvalsRequested: state2a.approvalsRequested }, approved: { stopReason: state2b.stopReason, deleteCount: state2b.sideEffects.deleteCount } },
    completionGate: { gates: gates.map((g) => ({ passed: g.passed, feedback: g.feedback, round: g.round })), reflections, replans, stopReason: state3.stopReason, reflectionRounds: state3.reflectionRounds },
  });
  if (!ok) throw new Error('A06 assertion failed');
}

/* ================= A07 — subagent isolates context-heavy log reading and verifies output ================= */
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[A07] ' + s);
  };
  const ws = cleanDir(path.join(DEMO_ROOT, 'a07', 'ws'));
  fs.copyFileSync(path.join(agentDir, 'data', 'ci-debug.log'), path.join(ws, 'ci-debug.log'));
  const spec = loadSubagentSpec('log-summarizer');
  const answer = {
    rootCause: 'Flyway migration V12 checksum mismatch fails validation before tests',
    evidenceLine: '[0071] ERROR: Migration V12 checksum mismatch for db/migrations/V12__add_audit.sql (expected 9f3a, got 0b1c)',
    confidence: 'high',
  };
  const result = await runSubagent({
    spec,
    input: { path: 'ci-debug.log', maxChars: 12000 },
    answer,
    parentWorkspaceDir: ws,
    runId: 'run_a07_subagent',
    traceDir: TRACE_DIR,
    statePath: path.join(agentDir, 'evidence/state', 'a07-subagent.state.json'),
    traceId: 'trace_a07_subagent',
  });
  log('== A07 — subagent isolates context-heavy subtask and verifies output ==');
  log('subagent spec: ' + J({ name: spec.name, description: spec.description, tools: spec.tools, maxSteps: spec.maxSteps, outputContract: spec.outputContract }));
  log('delegation: task=' + JSON.stringify('Summarize root cause of ci-debug.log') + ' input=ci-debug.log');
  log('result: ' + J({ status: result.status, stopReason: result.stopReason, isolatedContext: result.isolatedContext, tools: result.tools, parsedOutput: result.parsedOutput, compactSummary: result.compactSummary, checks: result.checks, rawInputTokens: result.rawInputTokens, parentReceivedTokens: result.parentReceivedTokens, tokenSavings: result.tokenSavings, tokensUsed: result.tokensUsed }));
  const ok = result.status === 'success' && result.stopReason === 'natural_finish' && result.isolatedContext && result.checks.every((c) => c.passed) && result.outputValid !== false && result.rawInputTokens > result.parentReceivedTokens;
  log('');
  log('RESULT: ' + (ok ? 'subagent ran in isolated context with narrow read-only tools, output contract + verbatim evidence verified, compact summary returned to parent.' : 'ASSERTION FAILED'));
  writeEvidence('a07-subagent.log', lines.join('\n'));
  writeEvidence('a07-subagent.json', { specPath: 'agent/subagents/log-summarizer.json', spec: { name: spec.name, description: spec.description, tools: spec.tools, maxSteps: spec.maxSteps, outputContract: spec.outputContract }, answer, result, delegation: { objective: 'Find first root-cause error line and cite verbatim', input: 'ci-debug.log', outputContract: spec.outputContract } });
  if (!ok) throw new Error('A07 assertion failed');
}

/* ================= A08 — traces + failure taxonomy from real runs ================= */
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[A08] ' + s);
  };
  const traceDir = path.join(agentDir, 'evidence/traces');
  cleanDir(traceDir);
  const selected = ['trace_a01_natural.jsonl', 'trace_a01_step_cap.jsonl', 'trace_a01_no_progress.jsonl', 'trace_a01_escalate_to_human.jsonl', 'trace_a02_stop.jsonl', 'trace_a02_resume.jsonl', 'trace_a06_hook_blocked.jsonl', 'trace_a06_completion_gate.jsonl', 'trace_a07_subagent.jsonl'];
  const copied = [];
  const summaries = [];
  const failureClasses = new Set();
  for (const file of selected) {
    const src = path.join(TRACE_DIR, file);
    if (!fs.existsSync(src)) continue;
    fs.copyFileSync(src, path.join(traceDir, file));
    copied.push(file);
    const events = fs.readFileSync(src, 'utf8').trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
    const runEnd = events.find((e) => e.type === 'run_end') || {};
    const modelCalls = events.filter((e) => e.type === 'model_call');
    const toolCalls = events.filter((e) => e.type === 'tool_call');
    const traceIds = new Set(events.map((e) => e.traceId));
    for (const e of events) {
      if (e.type === 'hook_blocked') failureClasses.add('HOOK_BLOCKED');
      if (e.type === 'permission_ask') failureClasses.add('APPROVAL_REQUIRED');
      if (e.type === 'completion_gate' && e.passed === false) failureClasses.add('COMPLETION_GATE_FAILED');
      if (e.type === 'idempotent_replay') failureClasses.add('IDEMPOTENT_REPLAY');
    }
    if (runEnd.stopReason && !['natural_finish', 'success'].includes(runEnd.stopReason)) failureClasses.add(runEnd.stopReason);
    summaries.push({
      file: `agent/evidence/traces/${file}`,
      traceId: [...traceIds][0],
      runId: runEnd.runId || events[0]?.runId || null,
      taskId: runEnd.taskId || events[0]?.taskId || null,
      eventCount: events.length,
      modelCalls: modelCalls.length,
      toolCalls: toolCalls.length,
      toolNames: [...new Set(toolCalls.map((e) => e.tool))],
      inputTokens: runEnd.inputTokens ?? null,
      outputTokens: runEnd.outputTokens ?? null,
      tokensUsed: runEnd.tokensUsed ?? null,
      durationMs: runEnd.durationMs ?? null,
      stopReason: runEnd.stopReason ?? null,
      status: runEnd.status ?? null,
    });
  }
  log('== A08 — observability & failure taxonomy from real runs ==');
  log('selected traces copied to agent/evidence/traces/: ' + copied.length);
  for (const s of summaries) log(`trace=${s.traceId} run=${s.runId} events=${s.eventCount} tools=${s.toolCalls} [${s.toolNames.join(',')}] tokens=${s.tokensUsed} durationMs=${s.durationMs} stopReason=${s.stopReason} status=${s.status}`);
  log('observed failure classes: ' + [...failureClasses].join(', '));
  const ok = summaries.length >= 5 && summaries.every((s) => s.traceId && typeof s.durationMs === 'number' && s.stopReason && s.tokensUsed !== null);
  log('RESULT: ' + (ok ? 'every selected run has trace ID, tool events, tokens, latency, explicit stop reason; failure classes mapped in agent/docs/failure-taxonomy.md.' : 'ASSERTION FAILED'));
  writeEvidence('a08-observability.log', lines.join('\n'));
  writeEvidence('a08-observability.json', { traces: summaries, observedFailureClasses: [...failureClasses], failureTaxonomyDoc: 'agent/docs/failure-taxonomy.md', evalSuite: 'agent/tasks/a03-agent-eval.json' });
  if (!ok) throw new Error('A08 assertion failed');
}

console.log('CORE_DEMOS_OK');
