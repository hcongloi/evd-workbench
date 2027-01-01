import fs from 'node:fs';
import path from 'node:path';
import { validateSchema, formatValidationErrors, writeJson, ensureDir, resolveInside, nowIso } from './util.mjs';

export const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['goal', 'revision', 'steps'],
  properties: {
    goal: { type: 'string', minLength: 1 },
    revision: { type: 'integer', minimum: 1 },
    steps: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'title', 'done_when', 'status'],
        properties: {
          id: { type: 'string', minLength: 1 },
          title: { type: 'string', minLength: 1 },
          done_when: {
            type: 'object',
            additionalProperties: false,
            required: ['kind'],
            properties: {
              kind: { type: 'string', enum: ['file_exists', 'file_contains', 'tool_called', 'check_passed', 'always'] },
              path: { type: 'string' },
              text: { type: 'string' },
              tool: { type: 'string' },
              check: { type: 'string' },
            },
          },
          status: { type: 'string', enum: ['pending', 'running', 'done', 'failed', 'skipped'] },
          evidence: { type: 'array' },
          attempts: { type: 'integer', minimum: 0 },
        },
      },
    },
  },
};

export function validatePlan(plan) {
  const errors = validateSchema(PLAN_SCHEMA, plan, '$.plan');
  return { ok: errors.length === 0, errors, message: errors.length ? formatValidationErrors(errors) : '' };
}

export function createPlan({ goal, steps }) {
  const plan = {
    goal,
    revision: 1,
    steps: steps.map((s, i) => ({
      id: s.id || `S${i + 1}`,
      title: s.title,
      done_when: s.done_when,
      status: 'pending',
      evidence: [],
      attempts: 0,
    })),
  };
  plan.steps[0].status = 'running';
  const v = validatePlan(plan);
  if (!v.ok) throw new Error('INVALID_PLAN_SCHEMA: ' + v.message);
  return plan;
}

export function checkDoneWhen(doneWhen, ctx) {
  if (!doneWhen || !doneWhen.kind) return { passed: false, detail: 'missing done_when.kind' };
  const ws = ctx.workspaceDir;
  if (doneWhen.kind === 'always') return { passed: true, detail: 'always true' };
  if (doneWhen.kind === 'file_exists') {
    let abs;
    try {
      abs = resolveInside(ws, doneWhen.path);
    } catch (e) {
      return { passed: false, detail: e.message };
    }
    return { passed: fs.existsSync(abs), detail: `file_exists ${doneWhen.path} -> ${fs.existsSync(abs)}` };
  }
  if (doneWhen.kind === 'file_contains') {
    let abs;
    try {
      abs = resolveInside(ws, doneWhen.path);
    } catch (e) {
      return { passed: false, detail: e.message };
    }
    if (!fs.existsSync(abs)) return { passed: false, detail: `file_contains ${doneWhen.path} -> file missing` };
    const text = fs.readFileSync(abs, 'utf8');
    const passed = text.includes(doneWhen.text);
    return { passed, detail: `file_contains ${doneWhen.path} contains ${JSON.stringify(doneWhen.text)} -> ${passed}` };
  }
  if (doneWhen.kind === 'tool_called') {
    const passed = (ctx.state.toolHistory || []).some((t) => t.toolName === doneWhen.tool && !t.is_error);
    return { passed, detail: `tool_called ${doneWhen.tool} -> ${passed}` };
  }
  if (doneWhen.kind === 'check_passed') {
    const checks = ctx.state.lastChecks || [];
    const found = checks.find((c) => c.name === doneWhen.check);
    return { passed: Boolean(found && found.passed), detail: `check_passed ${doneWhen.check} -> ${Boolean(found && found.passed)}` };
  }
  return { passed: false, detail: `unknown done_when kind ${doneWhen.kind}` };
}

export function advancePlan(plan, state, ctx) {
  const events = [];
  let guard = 0;
  while (guard++ < plan.steps.length + 2) {
    const idx = plan.steps.findIndex((s) => s.status === 'pending' || s.status === 'running');
    if (idx < 0) break;
    const step = plan.steps[idx];
    if (step.status === 'pending') {
      step.status = 'running';
      ctx.state.currentStepIndex = idx;
      events.push({ type: 'step_started', stepId: step.id });
    }
    const check = checkDoneWhen(step.done_when, ctx);
    if (!check.passed) break;
    step.status = 'done';
    step.evidence.push({ at: nowIso(), detail: check.detail });
    const nextIdx = plan.steps.findIndex((s, i) => i !== idx && (s.status === 'pending' || s.status === 'running'));
    ctx.state.currentStepIndex = nextIdx >= 0 ? nextIdx : idx;
    events.push({ type: 'step_done', stepId: step.id, detail: check.detail });
    if (nextIdx < 0) break;
    // continue loop: next pending step becomes running and its done_when is checked immediately
  }
  return events;
}

export function replanAfterFailure(plan, failedStepId, reason, correctiveStep) {
  const failed = plan.steps.find((s) => s.id === failedStepId);
  if (failed) {
    failed.attempts += 1;
    failed.evidence.push({ at: nowIso(), failure: reason });
  }
  plan.revision += 1;
  const newId = correctiveStep.id || `${failedStepId || 'S'}-retry${plan.revision}`;
  const newStep = {
    id: newId,
    title: correctiveStep.title || 'Corrective step after failed check',
    done_when: correctiveStep.done_when,
    status: 'pending',
    evidence: [],
    attempts: 0,
  };
  plan.steps.push(newStep);
  if (failed) failed.status = 'pending';
  return { newStep, revision: plan.revision };
}

export function createState({ runId, traceId, taskId, goal, plan }) {
  return {
    runId,
    traceId,
    taskId,
    goal,
    plan,
    currentStepIndex: 0,
    status: 'pending',
    stopReason: null,
    finalMessage: null,
    modelCursor: 0,
    stepCount: 0,
    turns: 0,
    inputTokens: 0,
    outputTokens: 0,
    tokensUsed: 0,
    costUnits: 0,
    startedAt: nowIso(),
    updatedAt: nowIso(),
    endedAt: null,
    idempotencyCache: {},
    sideEffects: { writeFileCount: 0, shellCount: 0, memoryWriteCount: 0, deleteCount: 0 },
    toolHistory: [],
    lastChecks: [],
    context: {
      systemPrefix: '',
      toolsPrefix: '',
      summary: '',
      toolResults: [],
      tokens: 0,
    },
    contextEvents: [],
    reflectionRounds: 0,
    reflectionFeedback: [],
    planReplans: [],
    checkpoints: [],
    approvalsRequested: [],
    repeat: { lastHash: null, count: 0 },
  };
}

export function saveState(statePath, state) {
  ensureDir(path.dirname(statePath));
  state.updatedAt = nowIso();
  writeJson(statePath, state);
}

export function loadState(statePath) {
  if (!fs.existsSync(statePath)) return null;
  return JSON.parse(fs.readFileSync(statePath, 'utf8'));
}

export function checkpointState(state, statePath, trace, label = 'step') {
  const cp = {
    at: nowIso(),
    label,
    stepCount: state.stepCount,
    tokensUsed: state.tokensUsed,
    currentStepIndex: state.currentStepIndex,
    planRevision: state.plan.revision,
    stopReason: state.stopReason,
    status: state.status,
  };
  state.checkpoints.push(cp);
  saveState(statePath, state);
  trace.emit('checkpoint', { label, stepCount: state.stepCount, tokensUsed: state.tokensUsed, planRevision: state.plan.revision, status: state.status, statePath: path.basename(statePath) });
  return cp;
}
