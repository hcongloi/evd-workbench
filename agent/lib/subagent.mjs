/* Narrow subagent runner: isolated context, few read-only tools, strict output contract,
   verifies evidence against the original log, returns only a compact summary to parent. */
import fs from 'node:fs';
import path from 'node:path';
import { readJson, validateSchema, formatValidationErrors, estimateTokens, slug, writeJson } from './util.mjs';
import { createPlan } from './plan.mjs';
import { ScriptedModel } from './model.mjs';
import { createTrace } from './trace.mjs';
import { runAgentLoop } from './loop.mjs';
import { AGENT_TOOL_MAP } from './tools.mjs';

export const SUBAGENT_SPEC_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'description', 'tools', 'maxSteps', 'maxContextTokens', 'outputContract'],
  properties: {
    name: { type: 'string', pattern: '^[a-z][a-z0-9-]{2,40}$' },
    description: { type: 'string', minLength: 20 },
    objective: { type: 'string' },
    tools: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'string', minLength: 1 } },
    maxSteps: { type: 'integer', minimum: 1, maximum: 10 },
    maxContextTokens: { type: 'integer', minimum: 1000, maximum: 100000 },
    outputContract: { type: 'object' },
  },
};

export function validateSubagentSpec(spec) {
  const errors = validateSchema(SUBAGENT_SPEC_SCHEMA, spec, '$.subagent');
  if (errors.length) return { ok: false, errors, message: formatValidationErrors(errors) };
  for (const t of spec.tools) {
    const def = AGENT_TOOL_MAP.get(t);
    if (!def) return { ok: false, errors: [{ path: '$.tools', message: `unknown tool "${t}"` }], message: `unknown tool "${t}"` };
    if (!def.readOnly) return { ok: false, errors: [{ path: '$.tools', message: `tool "${t}" is not read-only (subagent must stay read-only)` }], message: `tool "${t}" is not read-only` };
  }
  return { ok: true, errors: [], message: '' };
}

export function loadSubagentSpec(name) {
  return readJson(`subagents/${name}.json`);
}

export async function runSubagent({
  spec,
  input,
  parentWorkspaceDir,
  runId,
  traceDir,
  statePath,
  answer,
  traceId,
  limitsOverrides = {},
}) {
  const specCheck = validateSubagentSpec(spec);
  if (!specCheck.ok) throw new Error('INVALID_SUBAGENT_SPEC: ' + specCheck.message);

  const allowed = new Set(spec.tools);
  const trace = createTrace({ traceDir, traceId: traceId || `trace_sub_${slug(spec.name)}_${slug(runId)}`, runId, taskId: spec.name, meta: { kind: 'subagent', spec: spec.name, parentWorkspace: '<parent-workspace>' } });
  const plan = createPlan({
    goal: `Subagent ${spec.name}: ${spec.objective || spec.description}`,
    steps: [{ id: 'S1', title: `Read input with allowed tools then return output contract`, done_when: { kind: 'tool_called', tool: 'read_file' } }],
  });
  const script =
    input.script ||
    [
      { type: 'tool_use', calls: [{ id: 'sub_call_read', name: 'read_file', arguments: { path: input.path, maxChars: input.maxChars || 6000 } }] },
      { type: 'final', message: JSON.stringify(answer) },
    ];
  const model = new ScriptedModel({ name: `mock-subagent-${spec.name}`, script });

  let logText = '';
  try {
    logText = fs.readFileSync(path.join(parentWorkspaceDir, input.path), 'utf8');
  } catch {}

  const checks = async (state) => {
    let parsed = null;
    let jsonOk = false;
    try {
      parsed = JSON.parse(state.finalMessage || '');
      jsonOk = true;
    } catch {}
    const schemaErrors = parsed ? validateSchema(spec.outputContract, parsed, '$.output') : [{ path: '$', message: 'not JSON' }];
    const evidenceOk = Boolean(parsed && typeof parsed.evidenceLine === 'string' && logText.includes(parsed.evidenceLine));
    return [
      { name: 'output:json_only', passed: jsonOk, detail: jsonOk ? 'final message is JSON' : 'final message must be JSON' },
      { name: 'output:schema_contract', passed: schemaErrors.length === 0, detail: schemaErrors.length ? formatValidationErrors(schemaErrors) : 'matches outputContract' },
      { name: 'evidence:verbatim_in_source', passed: evidenceOk, detail: evidenceOk ? 'evidenceLine found verbatim in source log' : 'evidenceLine not found in source log' },
    ];
  };

  const state = await runAgentLoop({
    runId,
    taskId: spec.name,
    goal: plan.goal,
    plan,
    model,
    workspaceDir: parentWorkspaceDir,
    statePath,
    trace,
    mode: 'plan', // read-only by construction; tools list also restricts everything
    checks,
    limitsOverrides: { ...limitsOverrides, maxSteps: Math.min(limitsOverrides.maxSteps || spec.maxSteps, spec.maxSteps), contextWindowTokens: spec.maxContextTokens },
    allowedToolsOverride: spec.tools,
  });

  let parsed = null;
  try {
    parsed = JSON.parse(state.finalMessage || '');
  } catch {}
  const summaryText = parsed ? `${parsed.rootCause} (evidence: "${parsed.evidenceLine}", confidence=${parsed.confidence})` : String(state.finalMessage || '').slice(0, 240);
  const rawTokens = estimateTokens(logText);
  const parentTokens = estimateTokens(summaryText);
  const result = {
    subagent: spec.name,
    runId,
    traceId: trace.traceId,
    status: state.status,
    stopReason: state.stopReason,
    modelUsed: model.name,
    isolatedContext: true,
    tools: spec.tools,
    outputContract: spec.outputContract,
    parsedOutput: parsed,
    compactSummary: summaryText,
    checks: state.lastChecks,
    tokensUsed: state.tokensUsed,
    contextTokens: state.context?.tokens || null,
    parentReceivedTokens: parentTokens,
    rawInputTokens: rawTokens,
    tokenSavings: rawTokens > 0 ? Number((1 - parentTokens / rawTokens).toFixed(3)) : 0,
    evidence: { sourcePath: input.path, verbatimLine: parsed?.evidenceLine || null },
  };
  return result;
}
