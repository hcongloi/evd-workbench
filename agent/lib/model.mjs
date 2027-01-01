/* Deterministic scripted mock model adapter for the mock project.
   Interface matches a provider client: next(state/context) -> { action, usage }.
   Task fixtures define scripts; trials use different scripts to simulate model variance.
   Token usage is estimated deterministically from context/response unless a fixture overrides it. */
import { estimateTokens, sleep, nowIso } from './util.mjs';

export class ScriptedModel {
  constructor({ name = 'mock-agent-model-v1', script = [], effort = 'low' }) {
    this.name = name;
    this.effort = effort;
    this.script = script;
    this.calls = 0;
  }

  async next({ state, contextTokens, feedback }) {
    const cursor = state.modelCursor || 0;
    const entry = this.script[cursor] || {
      type: 'final',
      message: 'Script exhausted: ending explicitly with the work completed so far.',
    };
    if (entry.delayMs) await sleep(entry.delayMs);
    this.calls += 1;
    const contextEstimate = Math.max(1, contextTokens ?? estimateTokens(state.context || {}));
    const action = {
      type: entry.type,
      ...(entry.calls ? { calls: JSON.parse(JSON.stringify(entry.calls)) } : {}),
      ...(entry.message !== undefined ? { message: entry.message } : {}),
      ...(entry.reason !== undefined ? { reason: entry.reason } : {}),
      ...(entry.partial !== undefined ? { partial: entry.partial } : {}),
    };
    const usage = {
      inputTokens: entry.usage?.inputTokens ?? contextEstimate,
      outputTokens: entry.usage?.outputTokens ?? estimateTokens(action),
      ...(entry.usage?.costUnits !== undefined ? { costUnits: entry.usage.costUnits } : {}),
    };
    return { action, usage, feedbackReceived: feedback || null, model: this.name, effort: this.effort, at: nowIso() };
  }
}

export function buildScriptFromOutcomes({ goodActions, badActions, outcomes }) {
  // Used by evaluation fixtures: each trial picks the good or bad action script.
  return outcomes.map((ok) => (ok ? goodActions : badActions));
}
