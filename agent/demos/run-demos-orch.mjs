import path from 'node:path';
import { repoRoot, ensureDir, writeEvidence } from '../lib/util.mjs';
import { runOrchestrator, evaluateDraftRubric, runBoundedEvaluator, calibrateEvaluator } from '../lib/orchestrator.mjs';

const TRACE_DIR = path.join(repoRoot, '.work/agent-orch-traces');
const STATE_DIR = path.join(repoRoot, '.work/agent-orch-state');
ensureDir(TRACE_DIR);
ensureDir(STATE_DIR);
const J = (v) => JSON.stringify(v, null, 2);

/* ================= O01 — routing first, then orchestrator-workers ================= */
let o01Multi = null;
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[O01] ' + s);
  };
  const simple = await runOrchestrator({
    runId: 'run_o01_simple',
    task: { id: 'O01-simple', title: 'Lookup single bug status', components: ['issue-status'] },
    workers: [{ name: 'worker-issue', component: 'issue-status', outcomes: ['ok'], summary: 'BUG-001 is Open, assignee Nguyễn Minh', tokens: 40, steps: 1 }],
    options: { concurrencyCap: 3 },
    traceDir: TRACE_DIR,
    stateRoot: STATE_DIR,
  });
  const multi = await runOrchestrator({
    runId: 'run_o01_multi',
    task: { id: 'O01-multi', title: 'Classify incident across Login / Search / Export', components: ['login', 'search', 'export'] },
    workers: [
      { name: 'worker-login', component: 'login', outcomes: ['ok'], delayMs: 10, summary: 'Login subsystem: 1 failing login testcase TC_IT_001', tokens: 50, steps: 1 },
      { name: 'worker-search', component: 'search', outcomes: ['ok'], delayMs: 10, summary: 'Search subsystem: result count mismatch TC_UT_004', tokens: 50, steps: 1 },
      { name: 'worker-export', component: 'export', outcomes: ['ok'], delayMs: 10, summary: 'Export subsystem: single-file check passes TC_UT_006', tokens: 50, steps: 1 },
    ],
    options: { concurrencyCap: 3 },
    traceDir: TRACE_DIR,
    stateRoot: STATE_DIR,
  });
  o01Multi = multi;
  log('== O01 — routing-first vs orchestrator-workers ==');
  log('simple task routing: ' + J(simple.routing));
  log(`simple task result: status=${simple.status} workers=${simple.workerResults.length} synthesis="${simple.synthesis.text.slice(0, 160)}…"`);
  log('multi task routing: ' + J(multi.routing));
  log(`multi task: status=${multi.status} workers=${multi.workerResults.length} maxConcurrentObserved=${multi.maxConcurrentObserved}/${multi.concurrencyCap}`);
  log('worker compact summaries: ' + J(multi.workerResults.map((w) => ({ worker: w.worker, summary: w.summary, compactSummaryOnly: w.compactSummaryOnly }))));
  log('synthesis: ' + multi.synthesis.text);
  log('provenanceOk=' + multi.synthesis.provenanceOk + ' usedWorkerOutputsOnly=' + multi.synthesis.usedWorkerOutputsOnly);
  const ok = simple.routing.chosenTopology === 'router-single-worker' && simple.status === 'success' && multi.routing.chosenTopology === 'orchestrator-workers' && multi.routing.routingEvaluatedFirst === true && multi.workerResults.length === 3 && multi.maxConcurrentObserved <= multi.concurrencyCap && multi.maxConcurrentObserved >= 2 && multi.status === 'success' && multi.synthesis.provenanceOk;
  log('RESULT: ' + (ok ? 'routing tried first; multi-component task fanned out to 3 bounded workers and synthesized from worker compacts only.' : 'ASSERTION FAILED'));
  writeEvidence('o01-routing-orchestration.log', lines.join('\n'));
  writeEvidence('o01-routing-orchestration.json', { simpleTask: simple, multiTask: multi, routingJustification: { answer: 'Single-intent bug lookup uses router + one worker (1.1x tokens); multi-system incident triage with independent subsystems uses orchestrator-workers (expected 2.4x tokens) because separate contexts improve coverage and a synthesis/evaluator can name failed subtasks.' } });
  if (!ok) throw new Error('O01 assertion failed');
}

/* ================= O02 — retries, transient vs permanent, idempotency, budgets ================= */
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[O02] ' + s);
  };
  const retryRun = await runOrchestrator({
    runId: 'run_o02_retries',
    task: { id: 'O02-retries', title: 'Retry and degradation scenario', components: ['transient', 'permanent', 'ok-part'] },
    workers: [
      { name: 'worker-transient', component: 'transient', outcomes: ['transient_429', 'transient_503', 'ok'], retryAfterMs: 12, tokens: 60, steps: 1, sideEffectId: 'recovery-write', summary: 'recovered after 429/503 retries' },
      { name: 'worker-permanent', component: 'permanent', outcomes: ['permanent_403'], tokens: 30, steps: 1, summary: 'never-returned' },
      { name: 'worker-ok', component: 'ok-part', outcomes: ['ok'], tokens: 50, steps: 1, summary: 'main work succeeded independently' },
    ],
    options: { transientBackoffMs: 5, transientRetryMax: 3, concurrencyCap: 3, workerTimeoutMs: 50 },
    traceDir: TRACE_DIR,
    stateRoot: STATE_DIR,
  });
  const budgetRun = await runOrchestrator({
    runId: 'run_o02_budget',
    task: { id: 'O02-budget', title: 'Budget exhausted scenario', components: ['a', 'b'] },
    workers: [
      { name: 'worker-a', component: 'a', outcomes: ['ok'], tokens: 150, steps: 1, summary: 'worker-a completed before budget check' },
      { name: 'worker-b', component: 'b', outcomes: ['ok'], tokens: 150, steps: 1, summary: 'worker-b should be skipped' },
    ],
    options: { maxTokensTotal: 100, concurrencyCap: 1, maxStepsTotal: 20, maxCostUnits: 100, wallClockMs: 5000 },
    traceDir: TRACE_DIR,
    stateRoot: STATE_DIR,
  });
  log('== O02 — retry classification, backoff, idempotent side effects, budgets ==');
  log('retry scenario: status=' + retryRun.status + ' maxConcurrent=' + retryRun.maxConcurrentObserved + '/' + retryRun.concurrencyCap);
  for (const w of retryRun.workerResults) log(`  ${w.worker}: status=${w.status} attempts=${w.attempts} class=${w.errorClass || '-'} reason=${w.errorReason || '-'} backoffDelaysMs=${JSON.stringify(w.backoffDelaysMs)} tokens=${w.tokensUsed} effectApplications=${w.effectApplications}`);
  log('  sideEffects: applications=' + retryRun.sideEffects.applications + ' keys=' + JSON.stringify(retryRun.sideEffects.idempotencyKeys));
  log('  failedSubtasks=' + JSON.stringify(retryRun.failedSubtasks));
  log('  synthesis=' + retryRun.synthesis.text);
  log('budget scenario: status=' + budgetRun.status + ' exhausted=' + budgetRun.budgets.exhausted + ' used=' + J(budgetRun.budgets.used));
  log('  workerResults=' + JSON.stringify(budgetRun.workerResults.map((w) => [w.worker, w.status, w.errorReason])));
  log('  bestDraft=' + J(budgetRun.bestDraft));
  log('  budget config (time/step/token/cost/concurrency): ' + J({ wallClockMs: budgetRun.budgets.wallClockMs, maxStepsTotal: budgetRun.budgets.maxStepsTotal, maxTokensTotal: budgetRun.budgets.maxTokensTotal, maxCostUnits: budgetRun.budgets.maxCostUnits, concurrencyCap: budgetRun.concurrencyCap }));
  const tw = retryRun.workerResults.find((w) => w.worker === 'worker-transient');
  const pw = retryRun.workerResults.find((w) => w.worker === 'worker-permanent');
  const bw = budgetRun.workerResults.find((w) => w.worker === 'worker-b');
  const ok =
    tw.status === 'success' && tw.attempts === 3 && tw.backoffDelaysMs.length === 2 && tw.effectApplications === 1 &&
    pw.status === 'failed' && pw.attempts === 1 && pw.errorClass === 'permanent' && retryRun.sideEffects.applications === 1 &&
    retryRun.status === 'partial_success' && retryRun.failedSubtasks.some((f) => f.worker === 'worker-permanent') &&
    budgetRun.status === 'budget_exhausted' && budgetRun.budgets.exhausted === true && budgetRun.bestDraft.status === 'budget_exhausted' && bw.status === 'skipped_budget';
  log('RESULT: ' + (ok ? 'transient retried with bounded backoff + idempotent side effect once; permanent no retry; budget exhausted returns best partial with explicit status.' : 'ASSERTION FAILED'));
  writeEvidence('o02-retries-budgets.log', lines.join('\n'));
  writeEvidence('o02-retries-budgets.json', { retryScenario: retryRun, budgetScenario: budgetRun, policy: { transient: 'retry up to transientRetryMax with exponential backoff + jitter; honor retry-after; idempotency key prevents duplicate side effects', permanent: 'no retry; name failed subtask in synthesis', budget: 'time/step/token/cost/concurrency budgets; exhausted returns status=budget_exhausted with bestDraft' } });
  if (!ok) throw new Error('O02 assertion failed');
}

/* ================= O03 — evaluator rubric + bounded revision loop + best draft ================= */
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[O03] ' + s);
  };
  const task = {
    id: 'O03-eval',
    title: 'Evaluator rubric bounded revision',
    requiredSections: ['Synthesis', 'Evidence:', '[worker-'],
    expectFailedSubtasks: true,
    passScore: 5,
    maxChars: 500,
  };
  const draftsPass = [
    { version: 1, text: 'Synthesis: first draft without worker citations and missing failed-subtask naming. Too vague.' },
    { version: 2, text: 'Synthesis: [worker-docs] wrote docs; [worker-tests] drafted tests. Evidence: worker compact summaries only. Failed subtasks: worker-api (timeout).' },
  ];
  const passRun = runBoundedEvaluator({ task, draftVersions: draftsPass, options: { maxRevisions: 2 } });

  const bestNotLastTask = { ...task, id: 'O03-best-not-last' };
  const draftsBestNotLast = [
    { version: 1, text: 'Synthesis: draft one agrees docs. Evidence: compact summaries only. Missing failed subtask line.' },
    { version: 2, text: 'Synthesis: [worker-docs] wrote docs. Evidence: worker compact summaries only. Failed subtasks: worker-api (timeout). ' + 'Detailed supporting words without new facts. '.repeat(15) },
    { version: 3, text: 'Synthesis: draft three is too short and loses citations.' },
  ];
  const bestNotLast = runBoundedEvaluator({ task: bestNotLastTask, draftVersions: draftsBestNotLast, options: { maxRevisions: 2 } });

  log('== O03 — rubric evaluator + bounded revision loop + best-draft selection ==');
  log('run 1 (pass after revision): generator=' + passRun.generatorModel + '/' + passRun.generatorPromptVersion + ' evaluator=' + passRun.evaluatorModel + '/' + passRun.evaluatorPromptVersion + ' differentModelOrPrompt=' + passRun.differentModelOrPrompt);
  log('  history: ' + J(passRun.history));
  log('  shippedVersion=' + passRun.shippedVersion + ' shippedScore=' + passRun.shippedScore + ' stoppedReason=' + passRun.stoppedReason + ' revisionsUsed=' + passRun.revisionsUsed + ' bounded=' + passRun.bounded);
  log('  before(v1) score=' + passRun.history[0].score + ' -> after(v2) score=' + passRun.shippedScore + ' | shipped=' + JSON.stringify(passRun.shippedDraft));
  log('run 2 (best draft not last, max revisions reached):');
  log('  history: ' + J(bestNotLast.history));
  log('  shippedVersion=' + bestNotLast.shippedVersion + ' shippedScore=' + bestNotLast.shippedScore + ' lastVersion=' + bestNotLast.history[bestNotLast.history.length - 1].version + ' shippedBestNotLast=' + bestNotLast.shippedBestNotLast + ' stoppedReason=' + bestNotLast.stoppedReason + ' revisionsUsed=' + bestNotLast.revisionsUsed + ' bounded=' + bestNotLast.bounded);
  const ok =
    passRun.history.length === 2 && passRun.history[0].score === 2 && passRun.shippedScore === 5 && passRun.stoppedReason === 'passed' && passRun.shippedVersion === 2 && passRun.bounded === true && passRun.differentModelOrPrompt === true &&
    bestNotLast.history.length === 3 && bestNotLast.shippedVersion === 2 && bestNotLast.shippedBestNotLast === true && bestNotLast.stoppedReason === 'max_revisions' && bestNotLast.bounded === true && bestNotLast.shippedScore > bestNotLast.history[2].score;
  log('RESULT: ' + (ok ? 'rubric evaluator uses different model/prompt from generator, feedback is specific, revision loop bounded, ships highest-scoring draft not last.' : 'ASSERTION FAILED'));
  writeEvidence('o03-evaluator-aggregation.log', lines.join('\n'));
  writeEvidence('o03-evaluator-aggregation.json', { passRun, bestNotLast, rubric: evaluateDraftRubric(draftsPass[0].text, task), rubricPass: evaluateDraftRubric(draftsPass[1].text, task), aggregationRule: 'synthesis uses only statements equal to worker compact summaries (provenance checked in O01/O04 logs)' });
  writeEvidence('o03-evaluator-aggregation.md', `# O03 — Evaluator & aggregation\n\n- Generator model/prompt: \`${passRun.generatorModel}\` / \`${passRun.generatorPromptVersion}\`\n- Evaluator model/prompt: \`${passRun.evaluatorModel}\` / \`${passRun.evaluatorPromptVersion}\` (different model/prompt)\n- Bounded revision: maxRevisions=${passRun.maxRevisions}, candidates evaluated ≤ ${passRun.maxCandidates}\n\n## Run 1 — before vs after revision\n\n| Version | Score | Passed | Feedback |\n| --- | --- | --- | --- |\n${passRun.history.map((h) => `| v${h.version} | ${h.score}/5 | ${h.passed ? '✅' : '❌'} | ${h.feedback.replace(/\|/g, '\\|')} |`).join('\n')}\n\nShipped: **v${passRun.shippedVersion}** (score ${passRun.shippedScore}/5), stopped=${passRun.stoppedReason}, revisions used=${passRun.revisionsUsed}.\n\n## Run 2 — ships best draft, not last\n\n| Version | Score | Passed | Feedback |\n| --- | --- | --- | --- |\n${bestNotLast.history.map((h) => `| v${h.version} | ${h.score}/5 | ${h.passed ? '✅' : '❌'} | ${h.feedback.replace(/\|/g, '\\|')} |`).join('\n')}\n\nShipped **v${bestNotLast.shippedVersion}** (score ${bestNotLast.shippedScore}), last generated was v${bestNotLast.history[bestNotLast.history.length - 1].version} (score ${bestNotLast.history[bestNotLast.history.length - 1].score}); shippedBestNotLast=${bestNotLast.shippedBestNotLast}; bounded=${bestNotLast.bounded}.\n`);
  if (!ok) throw new Error('O03 assertion failed');
}

/* ================= O04 — graceful degradation when a worker fails ================= */
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[O04] ' + s);
  };
  const run = await runOrchestrator({
    runId: 'run_o04_degrade',
    task: { id: 'O04-degrade', title: 'Graceful degradation with one failed worker', components: ['docs', 'tests', 'api'], expectFailedSubtasks: true },
    workers: [
      { name: 'worker-docs', component: 'docs', outcomes: ['ok'], summary: 'Docs artifact complete for release', tokens: 50, steps: 1 },
      { name: 'worker-tests', component: 'tests', outcomes: ['permanent_403'], tokens: 30, steps: 1 },
      { name: 'worker-api', component: 'api', outcomes: ['ok'], summary: 'API contract unchanged and reviewed', tokens: 50, steps: 1 },
    ],
    options: { concurrencyCap: 3 },
    traceDir: TRACE_DIR,
    stateRoot: STATE_DIR,
  });
  log('== O04 — graceful degradation when a worker fails ==');
  log('status=' + run.status + ' failedSubtasks=' + JSON.stringify(run.failedSubtasks));
  log('synthesis: ' + run.synthesis.text);
  log('provenanceOk=' + run.synthesis.provenanceOk + ' usedWorkerOutputsOnly=' + run.synthesis.usedWorkerOutputsOnly);
  const ok = run.status === 'partial_success' && run.failedSubtasks.length === 1 && run.failedSubtasks[0].worker === 'worker-tests' && run.synthesis.text.includes('Failed subtasks:') && run.synthesis.text.includes('worker-tests') && run.synthesis.text.includes('Docs artifact complete') && run.synthesis.text.includes('API contract unchanged') && run.synthesis.provenanceOk;
  log('RESULT: ' + (ok ? 'orchestrator returned partial_success, kept successful outputs and named the failed subtask in synthesis; no crash.' : 'ASSERTION FAILED'));
  writeEvidence('o04-graceful-degradation.log', lines.join('\n'));
  writeEvidence('o04-graceful-degradation.json', run);
  if (!ok) throw new Error('O04 assertion failed');
}

/* ================= O05 — fan-out bounds: concurrency cap, timeout, step cap, compact summaries, named failures ================= */
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[O05] ' + s);
  };
  const run = await runOrchestrator({
    runId: 'run_o05_bounds',
    task: { id: 'O05-bounds', title: 'Bounded fan-out with timeout and step cap', components: ['docs', 'tests', 'api', 'review'], expectFailedSubtasks: true },
    workers: [
      { name: 'worker-docs', component: 'docs', outcomes: ['ok'], delayMs: 12, tokens: 40, steps: 1, summary: 'Docs summary compact: release note drafted.' },
      { name: 'worker-tests', component: 'tests', outcomes: ['ok'], delayMs: 12, tokens: 40, steps: 1, summary: 'Tests summary compact: regression note drafted.' },
      { name: 'worker-api', component: 'api', outcomes: ['timeout'], tokens: 40, steps: 1, summary: 'should not be used' },
      { name: 'worker-review', component: 'review', outcomes: ['ok'], tokens: 40, steps: 5, summary: 'should not be used because step cap exceeded' },
    ],
    options: { concurrencyCap: 2, workerTimeoutMs: 25, workerStepCap: 2, transientRetryMax: 0 },
    traceDir: TRACE_DIR,
    stateRoot: STATE_DIR,
  });
  log('== O05 — bounded fan-out: concurrency cap, per-worker timeout, step cap, compact summaries ==');
  log('concurrencyCap=' + run.concurrencyCap + ' maxConcurrentObserved=' + run.maxConcurrentObserved);
  for (const w of run.workerResults) log(`  ${w.worker}: status=${w.status} attempts=${w.attempts} class=${w.errorClass || '-'} reason=${w.errorReason || '-'} summaryChars=${w.summary ? w.summary.length : 0} compactSummaryOnly=${w.compactSummaryOnly}`);
  log('failedSubtasks=' + JSON.stringify(run.failedSubtasks));
  log('synthesis includes named failed subtasks=' + run.synthesis.text.includes('Failed subtasks:') + ' provenanceOk=' + run.synthesis.provenanceOk);
  log('synthesis: ' + run.synthesis.text);
  const ok = run.maxConcurrentObserved <= run.concurrencyCap && run.maxConcurrentObserved >= 2 && run.status === 'partial_success' && run.failedSubtasks.some((f) => f.worker === 'worker-api') && run.failedSubtasks.some((f) => f.worker === 'worker-review' && /step_cap/.test(f.reason)) && run.workerResults.filter((w) => w.status === 'success').every((w) => w.summary.length <= 300 && w.compactSummaryOnly) && run.synthesis.provenanceOk && run.synthesis.text.includes('worker-api') && run.synthesis.text.includes('worker-review');
  log('RESULT: ' + (ok ? 'fan-out bounded by concurrency cap, worker timeout + step cap enforced, workers return compact summaries, failed subtasks named in synthesis.' : 'ASSERTION FAILED'));
  writeEvidence('o05-fanout-bounds.log', lines.join('\n'));
  writeEvidence('o05-fanout-bounds.json', run);
  if (!ok) throw new Error('O05 assertion failed');
}

/* ================= O06 / G6 #6 — evaluator calibration against 36 ratings ================= */
{
  const lines = [];
  const log = (s = '') => {
    lines.push(s);
    console.log('[O06] ' + s);
  };
  const cal = calibrateEvaluator();
  log('== O06 / G6 #6 — calibrate evaluator against 36 human-like ratings fixture ==');
  log('ratingsCount=' + cal.ratingsCount + ' inRequiredRange(30-50)=' + cal.inRequiredRange);
  log('fixtureSource: ' + cal.fixtureSource);
  log('generator=' + cal.generatorModel + '/' + cal.generatorPromptVersion + ' evaluator=' + cal.evaluatorModel + '/' + cal.evaluatorPromptVersion + ' differentModelOrPrompt=' + cal.differentModelOrPrompt);
  log('metrics: ' + J(cal.metrics));
  log('threshold: ' + J(cal.threshold) + ' meetsThreshold=' + cal.meetsThreshold);
  const ok = cal.inRequiredRange && cal.ratingsCount >= 30 && cal.ratingsCount <= 50 && cal.meetsThreshold === true && cal.differentModelOrPrompt === true && cal.metrics.mae >= 0;
  log('RESULT: ' + (ok ? 'evaluator calibrated against 36 ratings (30-50 range), different model/prompt from generator, within±1 agreement above threshold.' : 'ASSERTION FAILED'));
  writeEvidence('o06-evaluator-calibration.log', lines.join('\n'));
  writeEvidence('o06-evaluator-calibration.json', cal);
  writeEvidence('o06-evaluator-calibration.md', `# O06 / G6 #6 — Evaluator calibration\n\n- Ratings count: **${cal.ratingsCount}** (required 30–50): in range=${cal.inRequiredRange}\n- Fixture: ${cal.fixtureSource}\n- Generator: \`${cal.generatorModel}\` / \`${cal.generatorPromptVersion}\` · Evaluator: \`${cal.evaluatorModel}\` / \`${cal.evaluatorPromptVersion}\` (different model & prompt)\n- Metrics: MAE=${cal.metrics.mae}, exact agreement=${(cal.metrics.exactAgreementRate * 100).toFixed(1)}%, within±1=${(cal.metrics.withinOnePointRate * 100).toFixed(1)}%, Pearson=${cal.metrics.pearsonCorrelation}\n- Threshold: within±1 ≥ ${(cal.threshold.withinOnePointRateMin * 100).toFixed(0)}%, ratings 30–50 → **${cal.meetsThreshold ? 'PASS' : 'FAIL'}**\n\n> Transparency note: ${cal.fixtureSource}. The fixture is a mock-project artifact; production must replace it with real domain-expert human ratings.\n`);
  if (!ok) throw new Error('O06 calibration assertion failed');
}

console.log('ORCH_DEMOS_OK');
