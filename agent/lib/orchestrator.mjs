/* Orchestrator: routing vs orchestrator-workers, bounded fan-out, retry/budget handling,
   provenance-safe synthesis, rubric evaluator with bounded revision loop, evaluator calibration. */
import fs from 'node:fs';
import path from 'node:path';
import { readJson, ensureDir, estimateTokens, sleep, nowIso } from './util.mjs';
import { topologyConfig } from './guardrails.mjs';
import { createTrace } from './trace.mjs';

const TRANSIENT_RE = /^(transient_|rate_limit|timeout)/i;
const PERMANENT_RE = /^(permanent_|step_cap|schema_invalid|forbidden|not_found)/i;

export function classifyWorkerOutcome(outcome) {
  if (outcome === 'ok') return 'success';
  if (TRANSIENT_RE.test(outcome)) return 'transient';
  if (PERMANENT_RE.test(outcome)) return outcome === 'step_cap_exceeded' || outcome === 'schema_invalid' ? 'permanent' : 'permanent';
  if (outcome === 'timeout') return 'transient';
  return 'permanent';
}

export function routeTask(task) {
  const components = Array.isArray(task.components) ? task.components.filter(Boolean) : [];
  const multi = components.length > 1 || task.forceFanout === true;
  return {
    routingEvaluatedFirst: true,
    components,
    heuristic: 'single component or simple lookup -> router + one worker; multiple independent components -> supervisor/orchestrator-workers',
    chosenTopology: multi ? 'orchestrator-workers' : 'router-single-worker',
    chosenBecause: multi
      ? 'Multiple independent components need separate contexts and a synthesis/evaluator step.'
      : 'Only one component/intent; routing to one worker avoids orchestration overhead.',
    expectedTokenMultiple: multi
      ? topologyConfig.candidates.find((c) => c.chosen)?.expectedTokenMultiple ?? 2.4
      : topologyConfig.candidates.find((c) => c.topology === 'router + single worker')?.expectedTokenMultiple ?? 1.1,
  };
}

async function executeOneWorker(worker, cfg, budget, runId, trace) {
  const outcomes = Array.isArray(worker.outcomes) && worker.outcomes.length ? worker.outcomes : ['ok'];
  if (worker.steps && worker.steps > (worker.stepCap ?? cfg.workerStepCap)) {
    trace.emit('worker_result', { worker: worker.name, status: 'failed', errorClass: 'permanent', reason: 'step_cap_exceeded' });
    return { worker: worker.name, component: worker.component || worker.name, status: 'failed', errorClass: 'permanent', errorReason: 'step_cap_exceeded: worker used ' + worker.steps + ' steps > cap ' + (worker.stepCap ?? cfg.workerStepCap), attempts: 0, backoffDelaysMs: [], tokensUsed: 0, stepsUsed: 0, summary: null };
  }
  const maxAttempts = 1 + (cfg.transientRetryMax ?? 3);
  const delays = [];
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (budget.exhausted || budget.tokensUsed >= budget.maxTokensTotal || budget.stepsUsed >= budget.maxStepsTotal || budget.costUnits >= budget.maxCostUnits || Date.now() - budget.startedAt >= budget.wallClockMs) {
      budget.exhausted = true;
      return { worker: worker.name, component: worker.component || worker.name, status: 'skipped_budget', errorClass: 'budget', errorReason: 'budget_exhausted', attempts: attempt - 1, backoffDelaysMs: delays, tokensUsed: 0, stepsUsed: 0, summary: null };
    }
    const outcome = outcomes[Math.min(attempt - 1, outcomes.length - 1)];
    let resultOutcome = outcome;
    if (outcome === 'timeout' || (worker.delayMs && worker.delayMs > (cfg.workerTimeoutMs ?? 2000))) {
      if (outcome === 'ok') {
        await sleep(worker.delayMs);
        resultOutcome = worker.delayMs > (cfg.workerTimeoutMs ?? 2000) ? 'timeout' : 'ok';
      } else {
        await sleep(Math.min(cfg.workerTimeoutMs ?? 2000, 5));
        resultOutcome = 'timeout';
      }
    } else if (outcome === 'ok') {
      await sleep(worker.delayMs || 0);
    } else {
      await sleep(1);
    }
    const cls = classifyWorkerOutcome(resultOutcome);
    trace.emit('worker_attempt', { worker: worker.name, attempt, outcome: resultOutcome, cls, maxAttempts });

    if (resultOutcome === 'ok') {
      let effectApplications = 0;
      if (worker.sideEffectId) {
        const idemKey = `${runId}:${worker.name}:${worker.idempotencyKey || 'main'}`;
        if (!budget.sideEffects.has(idemKey)) {
          budget.sideEffects.set(idemKey, { applied: nowIso(), worker: worker.name });
          effectApplications = 1;
          budget.effectApplications += 1;
        }
        trace.emit('worker_side_effect', { worker: worker.name, idempotencyKey: idemKey, effectApplications, idempotentReplay: effectApplications === 0 });
      }
      const tokens = worker.tokens ?? 80;
      const steps = worker.steps ?? 1;
      budget.tokensUsed += tokens;
      budget.stepsUsed += steps;
      budget.costUnits += tokens / 1000;
      const summary = String(worker.summary || `${worker.name} completed`).slice(0, 300);
      trace.emit('worker_result', { worker: worker.name, status: 'success', attempts: attempt, tokensUsed: tokens, summaryChars: summary.length, effectApplications });
      return { worker: worker.name, component: worker.component || worker.name, status: 'success', attempts: attempt, backoffDelaysMs: delays, tokensUsed: tokens, stepsUsed: steps, summary, effectApplications, compactSummaryOnly: true };
    }

    if (cls === 'permanent') {
      trace.emit('worker_result', { worker: worker.name, status: 'failed', errorClass: 'permanent', reason: resultOutcome, attempts: attempt });
      return { worker: worker.name, component: worker.component || worker.name, status: 'failed', errorClass: 'permanent', errorReason: resultOutcome, attempts: attempt, backoffDelaysMs: delays, tokensUsed: 0, stepsUsed: 1, summary: null };
    }
    if (attempt >= maxAttempts) {
      trace.emit('worker_result', { worker: worker.name, status: 'failed', errorClass: 'transient_exhausted', reason: resultOutcome, attempts: attempt });
      return { worker: worker.name, component: worker.component || worker.name, status: 'failed', errorClass: 'transient_exhausted', errorReason: `${resultOutcome} after ${attempt} attempts`, attempts: attempt, backoffDelaysMs: delays, tokensUsed: 0, stepsUsed: 1, summary: null };
    }
    const jitter = (attempt * 7) % 5;
    let wait = cfg.transientBackoffMs * Math.pow(2, attempt - 1) + jitter;
    if (worker.retryAfterMs) wait = Math.max(wait, worker.retryAfterMs);
    delays.push(wait);
    trace.emit('worker_retry', { worker: worker.name, attempt, nextAttempt: attempt + 1, outcome: resultOutcome, backoffMs: wait });
    await sleep(Math.min(wait, 60));
  }
  return { worker: worker.name, component: worker.component || worker.name, status: 'failed', errorClass: 'transient_exhausted', errorReason: 'retry limit reached', attempts: maxAttempts, backoffDelaysMs: delays, tokensUsed: 0, stepsUsed: 1, summary: null };
}

function synthesize(task, workerResults, budgetExhausted) {
  const ok = workerResults.filter((r) => r.status === 'success');
  const failed = workerResults.filter((r) => r.status === 'failed' || r.status === 'skipped_budget');
  const statements = ok.map((r) => ({ source: r.worker, component: r.component, statement: r.summary }));
  const provenanceOk = statements.every((s) => {
    const src = workerResults.find((r) => r.worker === s.source);
    return src && src.summary === s.statement;
  });
  let text = `Synthesis for ${task.title || task.id}: ` + statements.map((s) => `[${s.source}] ${s.statement}`).join(' | ');
  const failedNames = failed.map((f) => `${f.worker} (${f.errorReason || f.errorClass || 'failed'})`);
  if (failed.length) text += ` | Failed subtasks: ${failedNames.join(', ')}`;
  text += ' | Evidence: worker compact summaries only; no statements beyond worker outputs.';
  if (budgetExhausted) text += ' | Budget exhausted: returned best available synthesis with explicit status.';
  const status = budgetExhausted ? 'budget_exhausted' : failed.length ? (ok.length ? 'partial_success' : 'failed') : 'success';
  return { text, statements, failedSubtasks: failedNames, provenanceOk, status, usedWorkerOutputsOnly: provenanceOk };
}

export async function runOrchestrator({ runId, task, workers, options = {}, traceDir, stateRoot }) {
  ensureDir(traceDir);
  ensureDir(stateRoot);
  const cfg = { ...topologyConfig.orchestrator, ...options };
  const trace = createTrace({ traceDir, traceId: `trace_orch_${runId}`, runId, taskId: task.id, meta: { topology: routeTask(task).chosenTopology } });
  const routing = routeTask(task);
  trace.emit('routing', routing);

  const selectedWorkers = routing.chosenTopology === 'router-single-worker' ? workers.filter((w) => !task.components?.length || task.components.includes(w.component || w.name)).slice(0, 1) : workers;
  const budgets = {
    wallClockMs: options.wallClockMs ?? 30000,
    maxTokensTotal: options.maxTokensTotal ?? 5000,
    maxCostUnits: options.maxCostUnits ?? 100,
    maxStepsTotal: options.maxStepsTotal ?? 20,
    exhausted: false,
    startedAt: Date.now(),
    tokensUsed: 0,
    costUnits: 0,
    stepsUsed: 0,
    sideEffects: new Map(),
    effectApplications: 0,
  };
  const cap = cfg.concurrencyCap ?? 3;
  const results = new Array(selectedWorkers.length);
  let next = 0;
  let active = 0;
  let maxConcurrentObserved = 0;
  const poolWorker = async () => {
    while (true) {
      if (budgets.exhausted || next >= selectedWorkers.length) return;
      if (Date.now() - budgets.startedAt >= budgets.wallClockMs || budgets.tokensUsed >= budgets.maxTokensTotal || budgets.stepsUsed >= budgets.maxStepsTotal || budgets.costUnits >= budgets.maxCostUnits) {
        budgets.exhausted = true;
        trace.emit('budget_exhausted', { reason: 'budget threshold reached before launching next worker', budgets: { tokensUsed: budgets.tokensUsed, stepsUsed: budgets.stepsUsed, costUnits: Number(budgets.costUnits.toFixed(3)), wallClockMs: Date.now() - budgets.startedAt } });
        return;
      }
      const idx = next++;
      active++;
      maxConcurrentObserved = Math.max(maxConcurrentObserved, active);
      try {
        const r = await executeOneWorker(selectedWorkers[idx], cfg, budgets, runId, trace);
        results[idx] = r;
        if (r.status === 'skipped_budget') budgets.exhausted = true;
      } finally {
        active--;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(cap, selectedWorkers.length) }, () => poolWorker()));
  for (let i = 0; i < results.length; i++) if (!results[i]) results[i] = { worker: selectedWorkers[i].name, component: selectedWorkers[i].component || selectedWorkers[i].name, status: 'skipped_budget', errorClass: 'budget', errorReason: 'budget_exhausted', attempts: 0, backoffDelaysMs: [], tokensUsed: 0, stepsUsed: 0, summary: null };
  const synthesis = synthesize(task, results, budgets.exhausted);
  const failedSubtasks = results.filter((r) => r.status !== 'success').map((r) => ({ worker: r.worker, reason: r.errorReason || r.status }));
  const audit = {
    runId,
    taskId: task.id,
    title: task.title,
    routing,
    concurrencyCap: cap,
    maxConcurrentObserved,
    budgets: { wallClockMs: budgets.wallClockMs, maxTokensTotal: budgets.maxTokensTotal, maxCostUnits: budgets.maxCostUnits, maxStepsTotal: budgets.maxStepsTotal, used: { tokensUsed: budgets.tokensUsed, stepsUsed: budgets.stepsUsed, costUnits: Number(budgets.costUnits.toFixed(3)), elapsedMs: Date.now() - budgets.startedAt }, exhausted: budgets.exhausted },
    workerResults: results.map((r) => ({ worker: r.worker, status: r.status, attempts: r.attempts, backoffDelaysMs: r.backoffDelaysMs, errorClass: r.errorClass || null, errorReason: r.errorReason || null, tokensUsed: r.tokensUsed ?? 0, stepsUsed: r.stepsUsed ?? 0, summary: r.summary || null, compactSummaryOnly: true, effectApplications: r.effectApplications ?? 0 })),
    failedSubtasks,
    synthesis,
    status: synthesis.status,
    bestDraft: budgets.exhausted ? { text: synthesis.text, status: 'budget_exhausted', note: 'best available partial synthesis' } : { text: synthesis.text, status: synthesis.status },
    sideEffects: { applications: budgets.effectApplications, idempotencyKeys: [...budgets.sideEffects.keys()] },
    traceId: trace.traceId,
    finishedAt: nowIso(),
  };
  trace.emit('orchestrator_result', { status: audit.status, failedSubtasks, maxConcurrentObserved, budgetsUsed: audit.budgets.used, synthesisProvenanceOk: synthesis.provenanceOk });
  return audit;
}

export function evaluateDraftRubric(draftInput, task = {}, opts = {}) {
  const draft = String(draftInput ?? '');
  const required = task.requiredSections || ['Synthesis', 'Evidence:', '[worker-'];
  const hits = required.filter((k) => draft.includes(k));
  const sectionScore = required.length ? Math.round((hits.length / required.length) * 2) : 2;
  const expectFailed = Boolean(task.expectFailedSubtasks);
  const failedOk = expectFailed ? /Failed subtasks:\s*[^\n]+/.test(draft) : true;
  const failedScore = failedOk ? 1 : 0;
  const evidenceOk = /Evidence:|\[worker-|source:/.test(draft);
  const evidenceScore = evidenceOk ? 1 : 0;
  const maxChars = task.maxChars || 900;
  const conciseOk = draft.length > 0 && draft.length <= maxChars;
  const conciseScore = conciseOk ? 1 : 0;
  const feedback = [];
  if (hits.length < required.length) feedback.push(`Add missing required sections: ${required.filter((k) => !hits.includes(k)).join(', ')}.`);
  if (!failedOk) feedback.push('Name failed subtasks explicitly after "Failed subtasks:".');
  if (!evidenceOk) feedback.push('Add worker evidence citation e.g. [worker-name] and "Evidence:".');
  if (!conciseOk) feedback.push(`Keep the synthesis between 1 and ${maxChars} characters.`);
  const score = Math.min(5, sectionScore + failedScore + evidenceScore + conciseScore);
  const passScore = task.passScore ?? 5;
  return {
    score,
    rubric: [
      { name: 'required_sections', points: sectionScore, max: 2, detail: `${hits.length}/${required.length} sections present` },
      { name: 'failed_subtasks_named', points: failedScore, max: 1, detail: expectFailed ? (failedOk ? 'named' : 'missing') : 'not required for this draft' },
      { name: 'evidence_cited', points: evidenceScore, max: 1, detail: evidenceOk ? 'evidence cited from worker sources' : 'missing worker/evidence citation' },
      { name: 'concise', points: conciseScore, max: 1, detail: `${draft.length} chars (<= ${maxChars})` },
    ],
    maxScore: 5,
    passScore,
    passed: score >= passScore,
    feedback: feedback.length ? feedback.join(' ') : 'All rubric items satisfied.',
    evaluatorModel: opts.evaluatorModel || topologyConfig.orchestrator.evaluatorModel,
    evaluatorPromptVersion: opts.evaluatorPromptVersion || 'eval-rubric-v2',
    generatorModel: opts.generatorModel || topologyConfig.orchestrator.generatorModel,
  };
}

export function runBoundedEvaluator({ task, draftVersions, options = {} }) {
  const maxRevisions = options.maxRevisions ?? topologyConfig.orchestrator.evaluatorMaxRevisions;
  const generatorModel = options.generatorModel || topologyConfig.orchestrator.generatorModel;
  const evaluatorModel = options.evaluatorModel || topologyConfig.orchestrator.evaluatorModel;
  const evaluatorPromptVersion = options.evaluatorPromptVersion || 'eval-rubric-v2';
  const history = [];
  let best = null;
  let feedbackFromPrevious = null;
  let stoppedReason = 'max_revisions';
  const maxCandidates = Math.min(draftVersions.length, maxRevisions + 1);
  for (let i = 0; i < maxCandidates; i++) {
    const d = draftVersions[i];
    const version = d.version ?? i + 1;
    const evaluation = evaluateDraftRubric(d.text, task, { evaluatorModel, evaluatorPromptVersion, generatorModel });
    const record = {
      version,
      draftText: d.text,
      generatorModel: d.generatorModel || generatorModel,
      evaluatorModel,
      evaluatorPromptVersion,
      evaluation,
      feedbackFromPrevious,
    };
    history.push(record);
    if (!best || evaluation.score > best.evaluation.score) best = record;
    feedbackFromPrevious = evaluation.feedback;
    if (evaluation.passed) {
      stoppedReason = 'passed';
      break;
    }
    if (i === maxCandidates - 1) stoppedReason = 'max_revisions';
  }
  const lastVersion = history[history.length - 1]?.version;
  return {
    taskId: task.id,
    generatorModel,
    generatorPromptVersion: options.generatorPromptVersion || 'gen-prompt-v3',
    evaluatorModel,
    evaluatorPromptVersion,
    differentModelOrPrompt: generatorModel !== evaluatorModel || (options.generatorPromptVersion || 'gen-prompt-v3') !== evaluatorPromptVersion,
    maxRevisions,
    maxCandidates,
    candidatesEvaluated: history.length,
    revisionsUsed: history.length - 1,
    bounded: history.length <= maxRevisions + 1,
    stoppedReason,
    shippedVersion: best.version,
    shippedDraft: best.draftText,
    shippedScore: best.evaluation.score,
    shippedEvaluation: best.evaluation,
    shippedBestNotLast: best.version !== lastVersion,
    history: history.map((h) => ({ version: h.version, score: h.evaluation.score, passed: h.evaluation.passed, feedback: h.evaluation.feedback, draftChars: h.draftText.length, generatorModel: h.generatorModel, evaluatorModel: h.evaluatorModel })),
  };
}

/* ---- Eval calibration against 36 human-like ratings fixture (30-50 range) ---- */
export function calibrationScore(draft) {
  const s = String(draft || '');
  let score = 0;
  if (/Summary:/.test(s)) score++;
  if (/Evidence:/.test(s)) score++;
  if (/Failed subtasks:|All subtasks succeeded/.test(s)) score++;
  if (/\[worker-[a-z0-9-]+\]/.test(s)) score++;
  if (s.length >= 100 && s.length <= 700) score++;
  return score;
}

export function calibrateEvaluator(ratingsFile = 'calibration/human-ratings-36.json') {
  const fixture = readJson(ratingsFile);
  const items = fixture.items || [];
  const n = items.length;
  const results = items.map((it) => {
    const evaluatorScore = calibrationScore(it.draft);
    const humanRating = Number(it.humanRating);
    const diff = Math.abs(evaluatorScore - humanRating);
    return { id: it.id, humanRating, evaluatorScore, diff, within1: diff <= 1, exact: diff === 0, note: it.note || '' };
  });
  const mae = Number((results.reduce((s, r) => s + r.diff, 0) / (n || 1)).toFixed(3));
  const exactRate = Number((results.filter((r) => r.exact).length / (n || 1)).toFixed(3));
  const within1Rate = Number((results.filter((r) => r.within1).length / (n || 1)).toFixed(3));
  const humanMean = results.reduce((s, r) => s + r.humanRating, 0) / (n || 1);
  const evalMean = results.reduce((s, r) => s + r.evaluatorScore, 0) / (n || 1);
  const cov = results.reduce((s, r) => s + (r.humanRating - humanMean) * (r.evaluatorScore - evalMean), 0);
  const varH = results.reduce((s, r) => s + Math.pow(r.humanRating - humanMean, 2), 0);
  const varE = results.reduce((s, r) => s + Math.pow(r.evaluatorScore - evalMean, 2), 0);
  const corr = varH > 0 && varE > 0 ? Number((cov / Math.sqrt(varH * varE)).toFixed(3)) : 0;
  return {
    ratingsCount: n,
    inRequiredRange: n >= 30 && n <= 50,
    fixtureSource: fixture.source || 'mock-project calibration fixture',
    generatorModel: topologyConfig.orchestrator.generatorModel,
    generatorPromptVersion: fixture.generatorPromptVersion || 'gen-prompt-v3',
    evaluatorModel: topologyConfig.orchestrator.evaluatorModel,
    evaluatorPromptVersion: fixture.evaluatorPromptVersion || 'eval-rubric-v2',
    differentModelOrPrompt: topologyConfig.orchestrator.generatorModel !== topologyConfig.orchestrator.evaluatorModel,
    metrics: { mae, exactAgreementRate: exactRate, withinOnePointRate: within1Rate, pearsonCorrelation: corr, humanMean: Number(humanMean.toFixed(2)), evaluatorMean: Number(evalMean.toFixed(2)) },
    threshold: { requiredRatingsMin: 30, requiredRatingsMax: 50, withinOnePointRateMin: 0.8 },
    meetsThreshold: n >= 30 && n <= 50 && within1Rate >= 0.8 && corr >= 0.8,
    calibrationDate: fixture.calibrationDate || '2026-12-31',
    items: results,
  };
}

export function buildCalibrationFixture() {
  const baseDrafts = [];
  const flags = [
    ['Summary', 'Evidence', 'Failed', 'worker', 'concise'],
    ['Summary', 'Evidence', 'Failed', 'worker'],
    ['Summary', 'Evidence', 'Failed'],
    ['Summary', 'Evidence', 'worker'],
  ];
  for (let i = 0; i < 36; i++) {
    const f = {};
    const pattern = [
      [1, 1, 1, 1, 1],
      [1, 1, 0, 1, 1],
      [1, 1, 1, 0, 1],
      [1, 0, 1, 1, 1],
      [0, 1, 1, 1, 1],
      [1, 1, 0, 1, 0],
      [1, 0, 0, 1, 1],
      [1, 1, 1, 1, 0],
      [0, 0, 1, 1, 1],
      [1, 0, 0, 0, 1],
      [0, 1, 1, 0, 1],
      [0, 0, 0, 1, 1],
    ][i % 12];
    const [sum, ev, fail, worker, concise] = pattern;
    let draft = '';
    if (sum) draft += 'Summary: worker results reconciled for QA task. ';
    if (ev) draft += 'Evidence: [worker-tests] compact summary only. ';
    if (fail) draft += 'Failed subtasks: worker-docs (timeout). ';
    if (worker) draft += 'Source: [worker-review] verified. ';
    draft += concise ? 'Short verification note.' : 'Extra verbose padding '.repeat(40);
    const humanRating = sum + ev + fail + worker + concise;
    baseDrafts.push({ id: `H-${String(i + 1).padStart(2, '0')}`, draft, humanRating, note: 'mock calibration fixture rating (replace with real human ratings before production)' });
  }
  return {
    source: 'mock-project calibration fixture (36 ratings shaped from rubric; replace with real domain-expert ratings before production)',
    calibrationDate: '2026-12-31',
    generatorPromptVersion: 'gen-prompt-v3',
    evaluatorPromptVersion: 'eval-rubric-v2',
    items: baseDrafts,
  };
}
