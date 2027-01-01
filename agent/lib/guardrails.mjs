import { readJson } from './util.mjs';

export const runtimeConfig = readJson('config/runtime.json');
export const guardrailsConfig = readJson('config/guardrails.json');
export const topologyConfig = readJson('config/topology.json');

function compile(pattern) {
  return new RegExp(pattern, 'i');
}

export function evaluateHooks({ toolName, args }) {
  for (const hook of guardrailsConfig.hooks || []) {
    if (hook.whenTool !== toolName) continue;
    const source = hook.field ? String(args?.[hook.field] ?? '') : JSON.stringify(args ?? {});
    for (const pat of hook.denyPatterns || []) {
      if (compile(pat).test(source)) {
        return {
          action: hook.action || 'deny',
          hookId: hook.id,
          reason: hook.reason,
          matchedPattern: pat,
        };
      }
    }
  }
  return { action: 'allow' };
}

export function evaluatePermission({ toolName, mode, approval = false }) {
  const policy = runtimeConfig.toolPolicy;
  const selectedMode = mode || policy.defaultMode;
  const modeCfg = policy.modes[selectedMode];
  if (!modeCfg) return { action: 'deny', reason: `Unknown mode "${selectedMode}" (valid: ${Object.keys(policy.modes).join(', ')}).` };
  if (!modeCfg.allowedTools.includes(toolName)) {
    return {
      action: 'deny',
      reason: `Tool "${toolName}" is not allowed in ${selectedMode} mode. Allowed tools: ${modeCfg.allowedTools.join(', ')}.`,
    };
  }
  if ((policy.approvalRequired || []).includes(toolName) && !approval) {
    return {
      action: 'ask',
      reason: `Tool "${toolName}" is irreversible and requires explicit human approval before execution.`,
    };
  }
  return { action: 'allow', reason: 'allowed by mode + approval policy' };
}

export function completionGate({ plan, checks, maxFeedbackChars = 700 }) {
  const failures = [];
  const steps = plan?.steps || [];
  if (guardrailsConfig.completionGate.requireAllPlanStepsDone) {
    for (const st of steps) {
      if (st.status !== 'done') failures.push(`plan step ${st.id} is "${st.status}" (done_when: ${JSON.stringify(st.done_when)})`);
    }
  }
  if (guardrailsConfig.completionGate.requireChecksPassed) {
    if (!Array.isArray(checks) || checks.length === 0) {
      failures.push('no deterministic checks were run (schema/test/read-back) before natural finish');
    } else {
      for (const c of checks) if (!c.passed) failures.push(`check "${c.name}" failed: ${c.detail || 'no detail'}`);
    }
  }
  const passed = failures.length === 0;
  let feedback = passed ? 'Completion gate passed.' : `Completion gate failed: ${failures.join('; ')}. Fix exactly these items, then finish again.`;
  if (feedback.length > maxFeedbackChars) feedback = feedback.slice(0, maxFeedbackChars - 3) + '...';
  return { passed, failures, feedback };
}

export function commandAllowedByAllowlist(command) {
  const s = String(command || '').trim();
  return (guardrailsConfig.shellAllowlist || []).some((pat) => new RegExp(pat).test(s));
}
