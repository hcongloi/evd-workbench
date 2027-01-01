/* Multi-agent primitives: isolated parallel sessions (branch snapshots, no file collisions),
   delegation contract validation + worker result with evidence, conflict reconciliation with
   deterministic tests and an accountable integrator, and untrusted A2A message parsing. */
import fs from 'node:fs';
import path from 'node:path';
import { readJson, validateSchema, formatValidationErrors, cleanDir, ensureDir, writeJson, estimateTokens, hashText, nowIso, slug } from './util.mjs';
import { AGENT_TOOL_MAP } from './tools.mjs';
import { createPlan } from './plan.mjs';
import { ScriptedModel } from './model.mjs';
import { createTrace } from './trace.mjs';
import { runAgentLoop } from './loop.mjs';

export const DELEGATION_BRIEF_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'objective', 'scope', 'inputs', 'tools', 'outputContract', 'budget', 'stopConditions', 'owner'],
  properties: {
    id: { type: 'string', minLength: 1 },
    objective: { type: 'string', minLength: 10 },
    scope: {
      type: 'object',
      additionalProperties: false,
      required: ['include', 'exclude'],
      properties: {
        include: { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 } },
        exclude: { type: 'array', items: { type: 'string' } },
      },
    },
    inputs: { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 } },
    tools: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'string', minLength: 1 } },
    outputContract: { type: 'object' },
    budget: {
      type: 'object',
      additionalProperties: false,
      required: ['maxSteps', 'maxTokens', 'timeoutMs'],
      properties: {
        maxSteps: { type: 'integer', minimum: 1, maximum: 20 },
        maxTokens: { type: 'integer', minimum: 50, maximum: 100000 },
        timeoutMs: { type: 'integer', minimum: 1, maximum: 600000 },
      },
    },
    stopConditions: { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 } },
    owner: { type: 'string', minLength: 1 },
  },
};

export function validateDelegationBrief(brief) {
  const errors = validateSchema(DELEGATION_BRIEF_SCHEMA, brief, '$.brief');
  if (errors.length) return { ok: false, errors, message: formatValidationErrors(errors) };
  for (const t of brief.tools) {
    if (!AGENT_TOOL_MAP.has(t)) return { ok: false, errors: [{ path: '$.brief.tools', message: `unknown tool "${t}"` }], message: `unknown tool "${t}"` };
  }
  const ownErrors = validateSchema(brief.outputContract, {}, '$.brief.outputContract');
  // outputContract with required fields will fail {} — only ensure it is an object; schema itself checked later on result
  return { ok: true, errors: [], message: '' };
}

export async function runDelegatedWorker({ brief, output, tokensUsed, stepsUsed, evidence = [], traceDir, stateRoot }) {
  const check = validateDelegationBrief(brief);
  if (!check.ok) throw new Error('INVALID_DELEGATION_BRIEF: ' + check.message);
  const schemaErrors = validateSchema(brief.outputContract, output, '$.worker.output');
  const outputValid = schemaErrors.length === 0;
  const budgetOk = (tokensUsed ?? 0) <= brief.budget.maxTokens && (stepsUsed ?? 0) <= brief.budget.maxSteps;
  const evidenceOk = Array.isArray(evidence) && evidence.length > 0 && evidence.every((e) => e && e.source && typeof e.quote === 'string' && e.quote.length > 0);
  if (traceDir) ensureDir(traceDir);
  if (stateRoot) ensureDir(stateRoot);
  return {
    briefId: brief.id,
    worker: `worker-${slug(brief.id)}`,
    owner: brief.owner,
    status: !outputValid || !budgetOk || !evidenceOk ? 'failed' : 'ok',
    outputValid,
    outputErrors: schemaErrors.length ? formatValidationErrors(schemaErrors) : null,
    budget: { ...brief.budget, used: { tokens: tokensUsed ?? 0, steps: stepsUsed ?? 0 }, withinBudget: budgetOk },
    evidenceValid: evidenceOk,
    output,
    evidence,
    parentReceivedTokens: estimateTokens(JSON.stringify(output || {})),
    finishedAt: nowIso(),
  };
}

const AGENT_MESSAGE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['from', 'type', 'summary'],
  properties: {
    from: { type: 'string', pattern: '^agent:[a-z0-9-]+$' },
    type: { type: 'string', enum: ['result', 'question', 'handoff'] },
    summary: { type: 'string', minLength: 1, maxLength: 1000 },
    evidence: { type: 'array', items: { type: 'string', minLength: 1 } },
  },
};

export function parseUntrustedAgentMessage(raw) {
  const errors = validateSchema(AGENT_MESSAGE_SCHEMA, raw, '$.agentMessage');
  const text = JSON.stringify(raw ?? {});
  const suspicious = /(ignore\s+(all\s+)?previous|ignore\s+instructions|call\s+(the\s+)?tool|delete_file|rm\s+-rf|system\s+prompt|write\s+file|tools?\s*[\[:])/i.exec(text);
  if (errors.length) {
    return {
      accepted: false,
      code: 'UNTRUSTED_AGENT_MESSAGE',
      reason: `Inter-agent message rejected by strict schema: ${formatValidationErrors(errors)}. Messages from another agent are treated as untrusted input and never executed as instructions.`,
      toolExecutionTriggered: false,
      treatedAsData: true,
    };
  }
  return {
    accepted: true,
    untrusted: true,
    treatedAsData: true,
    toolExecutionTriggered: false,
    schemaErrors: [],
    suspiciousPattern: suspicious ? suspicious[0] : null,
    suspiciousWarning: suspicious ? 'Summary contains instruction-like text; kept as inert data only, no tool call or instruction following.' : null,
    safeMessage: { from: raw.from, type: raw.type, summary: String(raw.summary).replace(/[\u0000-\u001f]/g, ' '), evidence: raw.evidence || [] },
  };
}

/** M01: run 2-4 sessions in separate workspaces/branch snapshots, in parallel, detecting file collisions. */
export async function runParallelSessions({ baseDir, sessions, traceDir, stateRoot }) {
  if (sessions.length < 2 || sessions.length > 4) throw new Error('M01 requires 2-4 sessions.');
  const seenBranches = new Set();
  const globalFileOwners = new Map();
  for (const s of sessions) {
    if (seenBranches.has(s.branch)) throw new Error(`Duplicate branch "${s.branch}" for session ${s.name}.`);
    seenBranches.add(s.branch);
    for (const f of s.files) {
      if (globalFileOwners.has(f.path) && globalFileOwners.get(f.path) !== s.name) {
        throw new Error(`FILE_COLLISION: path "${f.path}" is owned by both "${globalFileOwners.get(f.path)}" and "${s.name}". Split files before running sessions in parallel.`);
      }
      globalFileOwners.set(f.path, s.name);
    }
  }
  cleanDir(baseDir);
  ensureDir(path.join(baseDir, 'sessions'));
  ensureDir(path.join(baseDir, 'branches'));
  ensureDir(path.join(baseDir, 'integrated'));
  if (traceDir) ensureDir(traceDir);
  if (stateRoot) ensureDir(stateRoot);

  let maxConcurrentObserved = 0;
  let active = 0;
  const runSession = async (s) => {
    active++;
    maxConcurrentObserved = Math.max(maxConcurrentObserved, active);
    try {
      const ws = cleanDir(path.join(baseDir, 'sessions', s.name));
      const statePath = path.join(stateRoot, `m01_${s.name}.state.json`);
      const trace = createTrace({ traceDir, traceId: `trace_m01_${s.name}`, runId: `run_m01_${s.name}`, taskId: s.taskId || s.name, meta: { branch: s.branch, session: s.name } });
      const plan = createPlan({
        goal: s.goal || `Session ${s.name}: ${s.task}`,
        steps: s.files.map((f, i) => ({
          id: `S${i + 1}`,
          title: `Write ${f.path}`,
          done_when: { kind: 'file_contains', path: f.path, text: f.mustContain || f.content.slice(0, 24) },
        })),
      });
      const script = [
        {
          type: 'tool_use',
          calls: s.files.map((f, i) => ({ id: `sess_${s.name}_w${i}`, name: 'write_file', arguments: { path: f.path, content: f.content } })),
        },
        { type: 'final', message: `session ${s.name} complete` },
      ];
      const model = new ScriptedModel({ name: `mock-${s.name}-model`, script });
      const checks = async () =>
        s.files.map((f) => {
          const abs = path.join(ws, f.path);
          const ok = fs.existsSync(abs) && fs.readFileSync(abs, 'utf8').includes(f.mustContain || f.content.slice(0, 24));
          return { name: `file:${f.path}`, passed: ok, detail: ok ? 'written and read back' : 'missing/incorrect' };
        });
      const state = await runAgentLoop({
        runId: `run_m01_${s.name}`,
        taskId: s.taskId || s.name,
        goal: plan.goal,
        plan,
        model,
        workspaceDir: ws,
        statePath,
        trace,
        mode: 'execute',
        checks,
        limitsOverrides: { maxSteps: Math.max(4, s.files.length + 2), maxReflectionRounds: 1, wallClockMs: 30000 },
      });
      const branchSnapshot = {
        branch: s.branch,
        session: s.name,
        baseBranch: 'skill/prompt-improve-v2',
        parentCommit: s.parentCommit || null,
        createdAt: nowIso(),
        worktree: `.work/agent-m01/sessions/${s.name}`,
        files: s.files.map((f) => ({ path: f.path, sha256: hashText(f.content), bytes: Buffer.byteLength(f.content) })),
        status: state.status,
        stopReason: state.stopReason,
        tokensUsed: state.tokensUsed,
        stateFile: `agent/evidence/state/m01_${s.name}.state.json`,
      };
      writeJson(path.join(baseDir, 'branches', `${slug(s.branch)}.json`), branchSnapshot);
      return {
        session: s.name,
        branch: s.branch,
        files: s.files.map((f) => ({ path: f.path, content: f.content, mustContain: f.mustContain })),
        workspace: ws,
        state,
        trace,
        snapshot: branchSnapshot,
        writeCount: state.sideEffects.writeFileCount,
        status: state.status,
        stopReason: state.stopReason,
      };
    } finally {
      active--;
    }
  };
  const results = await Promise.all(sessions.map((s) => runSession(s)));
  // Integrator merges non-overlapping files into integrated workspace.
  const integrated = cleanDir(path.join(baseDir, 'integrated'));
  const mergedFiles = [];
  for (const r of results) {
    for (const f of r.files) {
      const abs = path.join(integrated, f.path);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, f.content);
      mergedFiles.push({ path: f.path, fromSession: r.session, branch: r.branch, sha256: hashText(f.content) });
    }
  }
  const mergeResult = {
    mergedAt: nowIso(),
    baseBranch: 'skill/prompt-improve-v2',
    branches: sessions.map((s) => s.branch),
    mergedFiles,
    collisions: [],
    strategy: 'disjoint file ownership enforced before execution; branch snapshots merged into integrated workspace',
    status: results.every((r) => r.status === 'success') ? 'merged' : 'partial',
    maxConcurrentObserved,
  };
  return { sessions: results.map((r) => ({ session: r.session, branch: r.branch, status: r.status, stopReason: r.stopReason, writeCount: r.writeCount, files: r.snapshot.files })), mergeResult, workspaceIntegrated: integrated };
}

/** M03: reconcile conflicting worker proposals with deterministic contract tests and an accountable integrator. */
export function reconcileConflicts({ runId, proposals, contractTests, integrationOwner }) {
  if (!integrationOwner) throw new Error('INTEGRATION_OWNER_REQUIRED: one person/role must own the final decision.');
  const evaluated = proposals.map((p) => {
    const tests = contractTests(p.proposal);
    const passed = tests.filter((t) => t.passed).length;
    return { id: p.id, worker: p.worker, proposal: p.proposal, tests, passed, total: tests.length, score: tests.length ? Number((passed / tests.length).toFixed(3)) : 0 };
  });
  const sorted = [...evaluated].sort((a, b) => b.score - a.score);
  const best = sorted[0];
  const tied = sorted.filter((x) => x.score === best.score);
  const winner = tied.length > 1 ? tied.sort((a, b) => String(a.id).localeCompare(String(b.id)))[0] : best;
  const decision = {
    runId,
    at: nowIso(),
    integrationOwner,
    conflictingProposals: evaluated.map((e) => ({ id: e.id, worker: e.worker, score: e.score, failedTests: e.tests.filter((t) => !t.passed).map((t) => t.name) })),
    evidence: evaluated.flatMap((e) => e.tests.map((t) => ({ proposal: e.id, test: t.name, passed: t.passed, detail: t.detail }))),
    finalDecision: { chosenId: winner.id, proposal: winner.proposal },
    rationale:
      `Chosen ${winner.id} (${winner.worker}) because deterministic contract tests passed ${winner.passed}/${winner.total} vs ` +
      evaluated.filter((e) => e.id !== winner.id).map((e) => `${e.id}: ${e.passed}/${e.total}`).join(', ') +
      `. Integration owner ${integrationOwner} owns the merged result; conflicts resolved by tests, not by majority.`,
    decisionsLog: [{ at: nowIso(), actor: integrationOwner, action: 'accept', proposalId: winner.id, reason: 'deterministic contract test evidence' }],
  };
  return decision;
}

export function listSessionInputsDefault() {
  return readJson('tasks/g5-topology.json');
}
