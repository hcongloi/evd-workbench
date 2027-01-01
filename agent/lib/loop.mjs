/* Bounded agent loop with explicit exits, typed plan/state persistence, context compaction,
   deterministic completion gate, bounded reflection + replan, hooks/approvals and idempotency. */
import fs from 'node:fs';
import { runtimeConfig, guardrailsConfig, completionGate, evaluateHooks, evaluatePermission, commandAllowedByAllowlist } from './guardrails.mjs';
import { createPlan, validatePlan, createState, saveState, loadState, checkpointState, advancePlan, checkDoneWhen, replanAfterFailure } from './plan.mjs';
import { executeAgentTool, AGENT_TOOLS } from './tools.mjs';
import { estimateTokens, hashText, stableStringify, nowIso, slug } from './util.mjs';

function mergeLimits(overrides = {}) {
  return { ...runtimeConfig.limits, ...overrides };
}

function initStablePrefix(state) {
  if (!state.context.systemPrefix) {
    state.context.systemPrefix =
      'You are the KenshoBento bounded agent runtime. Read-only by default; hooks enforce must-always rules; completion gate verifies deterministic checks; every stop reason is explicit.';
    state.context.toolsPrefix = JSON.stringify(
      AGENT_TOOLS.map((t) => ({ name: t.name, description: t.description, readOnly: Boolean(t.readOnly), irreversible: Boolean(t.irreversible) })),
    );
    state.context.systemHash = hashText(state.context.systemPrefix);
    state.context.toolsHash = hashText(state.context.toolsPrefix);
  }
}

function contextTokenCount(state) {
  const c = state.context;
  const tr = (c.toolResults || []).reduce((s, r) => s + (r.tokens || estimateTokens(r.content || '')), 0);
  return estimateTokens(c.systemPrefix || '') + estimateTokens(c.toolsPrefix || '') + estimateTokens(c.summary || '') + tr;
}

function applyContextBudget(state, limits, trace) {
  const before = contextTokenCount(state);
  const threshold = limits.contextWindowTokens * limits.compactionThreshold;
  if (before < threshold) {
    state.context.tokens = before;
    return { compacted: false, tokensBefore: before, tokensAfter: before };
  }
  let clearedCount = 0;
  const list = state.context.toolResults || [];
  const keep = limits.keepRecentToolResults ?? 2;
  const cutoff = Math.max(0, list.length - keep);
  for (let i = 0; i < cutoff; i++) {
    const r = list[i];
    if (r.cleared) continue;
    const ph = `[cleared stale tool result ${r.id} (${r.toolName}); re-read only if needed]`;
    r.cleared = true;
    r.content = ph;
    r.tokens = estimateTokens(ph);
    clearedCount++;
  }
  const done = state.plan.steps.filter((s) => s.status === 'done').map((s) => s.id);
  const failed = state.plan.steps.filter((s) => s.status === 'failed').map((s) => s.id);
  const running = state.plan.steps[state.currentStepIndex]?.id || 'none';
  state.context.summary = `Compacted at step ${state.stepCount}: done=[${done.join(',')}] failed=[${failed.join(',')}] running=${running}. Decisions of record live in workspace files; stale tool outputs cleared.`.slice(0, 600);
  const after = contextTokenCount(state);
  const sysAfter = hashText(state.context.systemPrefix);
  const toolsAfter = hashText(state.context.toolsPrefix);
  const ev = {
    at: nowIso(),
    step: state.stepCount,
    threshold: Math.round(threshold),
    contextWindowTokens: limits.contextWindowTokens,
    tokensBefore: before,
    tokensAfter: after,
    clearedCount,
    systemPrefixHashBefore: state.context.systemHash,
    systemPrefixHashAfter: sysAfter,
    toolsPrefixHashBefore: state.context.toolsHash,
    toolsPrefixHashAfter: toolsAfter,
    prefixUnchanged: state.context.systemHash === sysAfter && state.context.toolsHash === toolsAfter,
  };
  if (!ev.prefixUnchanged) throw new Error('Internal error: stable system/tools prefix changed during compaction.');
  state.contextEvents.push(ev);
  trace.emit('context_compaction', ev);
  state.context.tokens = after;
  return { compacted: true, ...ev };
}

function pushToolResult(state, callId, toolName, stepId, result) {
  const raw = result.text || JSON.stringify(result.payload || {});
  const maxChars = 12000;
  const content = raw.length > maxChars ? raw.slice(0, maxChars) + `…[truncated ${raw.length - maxChars} chars]` : raw;
  state.context.toolResults.push({
    id: callId,
    toolName,
    stepId,
    content,
    tokens: estimateTokens(content),
    cleared: false,
    is_error: Boolean(result.is_error),
  });
}

function defaultChecks(state, ctx) {
  const validation = validatePlan(state.plan);
  const stepChecks = state.plan.steps.map((s) => {
    const r = checkDoneWhen(s.done_when, { workspaceDir: ctx.workspaceDir, state });
    return { name: `done_when:${s.id}`, passed: r.passed, detail: r.detail };
  });
  return [{ name: 'schema:typed_plan', passed: validation.ok, detail: validation.ok ? 'valid' : validation.message }, ...stepChecks];
}

export async function runAgentLoop(options) {
  const limits = mergeLimits(options.limitsOverrides);
  const costPer1k = options.costUnitsPer1k ?? runtimeConfig.costModel?.costUnitsPer1kTokens ?? 1;
  const statePath = options.statePath;
  const trace = options.trace;
  const workspaceDir = options.workspaceDir;
  const mode = options.mode || runtimeConfig.toolPolicy.defaultMode;
  const approvals = options.approvals || [];
  const runWallStart = Date.now();

  fs.mkdirSync(workspaceDir, { recursive: true });

  let state;
  let resumed = false;
  if (options.resume) {
    state = statePath ? loadState(statePath) : options.resumeState;
    if (!state) throw new Error(`Cannot resume: state file ${statePath} was not found. Start a new run or fix the state path.`);
    resumed = true;
    state.status = 'running';
    state.stopReason = null;
    state.endedAt = null;
    initStablePrefix(state);
    trace.emit('resume', {
      freshModelInstance: true,
      fromCheckpoints: state.checkpoints.length,
      currentStepIndex: state.currentStepIndex,
      modelCursor: state.modelCursor,
      stepCount: state.stepCount,
      tokensUsed: state.tokensUsed,
      planRevision: state.plan.revision,
      contextTokens: contextTokenCount(state),
    });
  } else {
    const plan = options.plan || createPlan({ goal: options.goal, steps: options.planSteps || [] });
    if (!validatePlan(plan).ok) throw new Error('Invalid typed plan: ' + validatePlan(plan).message);
    state = createState({ runId: options.runId, traceId: trace.traceId, taskId: options.taskId || null, goal: options.goal || plan.goal, plan });
    initStablePrefix(state);
    trace.emit('plan_created', { plan });
  }

  if (options.trace) state.traceId = options.trace ? trace.traceId : state.traceId;
  state.mode = mode;
  state.status = 'running';
  state.stopReason = null;

  const ctx = {
    workspaceDir,
    mode,
    approvals,
    memoryStore: options.memoryStore || null,
    runChecks: options.checks || null,
    tenant: options.tenant,
    user: options.user,
    allowedTools: options.allowedToolsOverride || null,
  };

  let stopped = false;
  let resultState = null;
  const safetyMaxIterations = 80;

  const finish = (stopReason, status, message, extra = {}) => {
    state.stopReason = stopReason;
    state.status = status;
    state.endedAt = nowIso();
    if (message !== undefined) state.finalMessage = message;
    if (statePath) saveState(statePath, state);
    trace.emit('run_end', {
      stopReason,
      status,
      steps: state.stepCount,
      turns: state.turns,
      tokensUsed: state.tokensUsed,
      inputTokens: state.inputTokens,
      outputTokens: state.outputTokens,
      costUnits: state.costUnits,
      durationMs: Date.now() - runWallStart,
      finalMessage: state.finalMessage,
      planRevision: state.plan.revision,
      reflectionRounds: state.reflectionRounds,
      ...extra,
    });
    stopped = true;
    resultState = state;
    return state;
  };

  try {
    for (let iter = 0; iter < safetyMaxIterations; iter++) {
      if (Date.now() - runWallStart >= limits.wallClockMs) return finish('wall_clock', 'incomplete', `Wall-clock limit ${limits.wallClockMs}ms exceeded; stopped with partial progress.`);
      if (state.steps >= limits.maxSteps || state.stepCount >= limits.maxSteps) return finish('step_cap', 'incomplete', `Step cap ${limits.maxSteps} reached; checkpoint saved for resume.`);
      if (state.turns >= limits.maxTurns) return finish('turn_cap', 'incomplete', `Turn cap ${limits.maxTurns} reached; checkpoint saved.`);
      if (state.tokensUsed >= limits.maxTokens) return finish('token_budget', 'incomplete', `Token budget ${limits.maxTokens} exhausted (used ${state.tokensUsed}); returning best state.`);
      if (state.costUnits >= limits.maxCostUnits) return finish('cost_budget', 'incomplete', `Cost budget ${limits.maxCostUnits} exhausted (used ${state.costUnits}); returning best state.`);

      applyContextBudget(state, limits, trace);
      const contextTokens = contextTokenCount(state) + estimateTokens(state.reflectionFeedback[state.reflectionFeedback.length - 1] || '');
      const modelStarted = Date.now();
      const modelOut = await options.model.next({ state, contextTokens, feedback: state.reflectionFeedback[state.reflectionFeedback.length - 1] || null });
      const action = modelOut.action;
      const usage = modelOut.usage || {};
      const inputTokens = usage.inputTokens ?? contextTokens;
      const outputTokens = usage.outputTokens ?? estimateTokens(action);
      const costUnits = usage.costUnits ?? ((inputTokens + outputTokens) / 1000) * costPer1k;
      state.turns += 1;
      state.inputTokens += inputTokens;
      state.outputTokens += outputTokens;
      state.tokensUsed += inputTokens + outputTokens;
      state.costUnits += costUnits;
      state.modelCursor += 1;
      trace.emit('model_call', {
        model: modelOut.model || options.model.name || 'mock-model',
        step: state.stepCount,
        actionType: action.type,
        inputTokens,
        outputTokens,
        costUnits,
        durationMs: Date.now() - modelStarted,
        reflectionRound: state.reflectionRounds,
      });

      if (action.type === 'max_tokens') {
        state.stepCount += 1;
        checkpointState(state, statePath, trace, 'model_max_tokens');
        return finish('model_max_tokens', 'incomplete', action.partial || 'Model stopped with max_tokens; output is partial and must not be treated as complete.', { tokensUsed: state.tokensUsed });
      }
      if (action.type === 'refusal') {
        state.stepCount += 1;
        checkpointState(state, statePath, trace, 'model_refusal');
        return finish('model_refusal', 'refused', action.reason || 'Model refused the request; escalate to a human for review.', { refusal: true });
      }
      if (action.type === 'pause_turn') {
        state.stepCount += 1;
        checkpointState(state, statePath, trace, 'model_pause_turn');
        return finish('model_pause_turn', 'paused', 'Model requested pause_turn; state persisted for explicit continuation.', { pause_turn: true });
      }

      if (action.type === 'tool_use') {
        const calls = action.calls || [];
        const stepId = state.plan.steps[state.currentStepIndex]?.id || `S${state.stepCount + 1}`;
        ctx.stepId = stepId;
        let escalate = null;
        const summaries = [];
        for (const call of calls) {
          const result = await executeAgentTool({ toolName: call.name, args: call.arguments || {}, ctx, state, trace });
          pushToolResult(state, call.id || `call_${state.turns}_${summaries.length}`, call.name, stepId, result);
          summaries.push({ name: call.name, args: call.arguments || {}, is_error: result.is_error, code: result.code, text: result.text });
          if (result.code === 'APPROVAL_REQUIRED') {
            escalate = { call, result };
            break;
          }
        }
        const planEvents = advancePlan(state.plan, state, { workspaceDir, state });
        for (const evn of planEvents) trace.emit(evn.type, evn);
        state.stepCount += 1;

        const h = hashText(stableStringify({ calls: calls.map((c) => ({ name: c.name, arguments: c.arguments || {} })), summaries: summaries.map((s) => ({ name: s.name, is_error: s.is_error, text: s.text.slice(0, 120) })) }));
        if (state.repeat.lastHash === h) state.repeat.count += 1;
        else state.repeat = { lastHash: h, count: 1 };

        if (escalate) {
          checkpointState(state, statePath, trace, 'escalate_to_human');
          return finish('escalate_to_human', 'awaiting_human', escalate.result.text, { approvalToken: escalate.result.payload?.approvalToken || null });
        }
        checkpointState(state, statePath, trace, `tool_step_${stepId}`);
        if (state.repeat.count >= limits.noProgressRepeatLimit) {
          return finish('no_progress', 'incomplete', `No-progress guard: identical action/result repeated ${state.repeat.count} times (limit ${limits.noProgressRepeatLimit}). Change approach or report the blocker.`, { repeatHash: state.repeat.lastHash });
        }
        continue;
      }

      if (action.type === 'final') {
        state.finalMessage = action.message || null;
        const checks = options.checks ? await options.checks(state) : defaultChecks(state, ctx);
        state.lastChecks = checks;
        const gate = completionGate({ plan: state.plan, checks, maxFeedbackChars: guardrailsConfig.completionGate.maxFeedbackChars });
        trace.emit('completion_gate', { passed: gate.passed, failures: gate.failures, feedback: gate.feedback, round: state.reflectionRounds + 1, checks: checks.map((c) => ({ name: c.name, passed: c.passed })) });
        if (gate.passed) {
          state.stepCount += 1;
          checkpointState(state, statePath, trace, 'natural_finish');
          return finish('natural_finish', 'success', action.message || 'Task completed; completion gate passed.');
        }
        state.stepCount += 1;
        state.reflectionRounds += 1;
        state.reflectionFeedback.push(gate.feedback);
        trace.emit('reflection', { round: state.reflectionRounds, feedback: gate.feedback, maxRounds: limits.maxReflectionRounds });
        if (state.reflectionRounds >= limits.maxReflectionRounds) {
          checkpointState(state, statePath, trace, 'reflection_cap');
          return finish('reflection_cap', 'blocked_by_gate', `Completion gate still failing after ${state.reflectionRounds} reflection rounds: ${gate.feedback}`, { gateFailures: gate.failures });
        }
        const target = state.plan.steps.find((s) => s.status !== 'done') || state.plan.steps[state.plan.steps.length - 1];
        const replan = replanAfterFailure(state.plan, target.id, gate.feedback, { title: 'Fix per completion gate feedback', done_when: target.done_when });
        state.planReplans.push({ at: nowIso(), failedStepId: target.id, reason: gate.feedback, newStepId: replan.newStep.id, revision: replan.revision });
        trace.emit('plan_replan', { failedStepId: target.id, newStepId: replan.newStep.id, revision: replan.revision, reason: gate.feedback });
        advancePlan(state.plan, state, { workspaceDir, state });
        checkpointState(state, statePath, trace, 'replan_after_gate');
        continue;
      }

      state.stepCount += 1;
      checkpointState(state, statePath, trace, 'unknown_action');
      return finish('invalid_model_action', 'error', `Model returned unknown action type "${action.type}". No silent error: stopping and reporting it.`);
    }
    return finish('loop_safety_cap', 'error', `Loop safety cap reached after ${safetyMaxIterations} iterations without an explicit exit.`);
  } catch (e) {
    trace.emit('internal_error', { message: e.message });
    return finish('internal_error', 'error', `Internal runtime error: ${e.message}`);
  } finally {
    if (stopped && statePath) saveState(statePath, resultState || state);
  }
}

export function evaluateChecksForTask(task, state) {
  const checks = [];
  for (const c of task?.checks || []) {
    if (c.kind === 'file_contains') {
      const p = `${state.workspaceDir || ''}`;
      // handled by caller-provided checks; placeholder kept for documentation
    }
  }
  return checks;
}
