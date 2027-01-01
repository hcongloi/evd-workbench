/* Agent tool belt: small, least-privilege, validated strictly.
   Hooks and permissions run in code before any action. Side-effect tools use
   idempotency keys derived from (runId, stepId, toolName) and are cached in state. */
import fs from 'node:fs';
import path from 'node:path';
import { validateSchema, formatValidationErrors, estimateTokens, hashText, slug, resolveInside, nowIso, stableStringify } from './util.mjs';
import { runtimeConfig, evaluateHooks, evaluatePermission, commandAllowedByAllowlist } from './guardrails.mjs';

const obj = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });

export const AGENT_TOOLS = [
  {
    name: 'read_file',
    description: 'Read a UTF-8 file inside the run workspace (read-only). Use for logs, notes and artifacts. Do not use absolute paths or .. traversal.',
    inputSchema: obj({ path: { type: 'string', minLength: 1 }, maxChars: { type: 'integer', minimum: 1, maximum: 20000 } }, ['path']),
    readOnly: true,
    sideEffect: false,
  },
  {
    name: 'list_files',
    description: 'List files inside the run workspace (read-only). Use before reading when the exact file name is unknown.',
    inputSchema: obj({ prefix: { type: 'string' } }),
    readOnly: true,
    sideEffect: false,
  },
  {
    name: 'run_checks',
    description: 'Run the deterministic task checks (tests/schema/read-back) for the current run. Results are used by done_when and the completion gate.',
    inputSchema: obj({ suite: { type: 'string' } }),
    readOnly: true,
    sideEffect: false,
  },
  {
    name: 'update_plan',
    description: 'Update a typed plan step (status/evidence). Plan lives in a file so decisions survive context loss.',
    inputSchema: obj({ stepId: { type: 'string', minLength: 1 }, status: { type: 'string', enum: ['pending', 'running', 'done', 'failed', 'skipped'] }, evidence: { type: 'string' } }, ['stepId', 'status']),
    readOnly: false,
    sideEffect: true,
  },
  {
    name: 'write_file',
    description: 'Write a UTF-8 file inside the workspace (execute mode only). Deterministic side-effect idempotency key is (runId, stepId, toolName).',
    inputSchema: obj({ path: { type: 'string', minLength: 1 }, content: { type: 'string', maxLength: 20000 } }, ['path', 'content']),
    readOnly: false,
    sideEffect: true,
  },
  {
    name: 'run_shell',
    description: 'Run an allowlisted non-destructive shell command in the workspace (execute mode only). Dangerous patterns are blocked by a code hook.',
    inputSchema: obj({ command: { type: 'string', minLength: 1, maxLength: 300 } }, ['command']),
    readOnly: false,
    sideEffect: true,
  },
  {
    name: 'memory_write',
    description: 'Insert or update a long-term memory entry scoped per tenant/user. Requires source and YYYY-MM-DD date; credentials are rejected.',
    inputSchema: obj({ key: { type: 'string', minLength: 1, maxLength: 80 }, value: { type: 'string', minLength: 1, maxLength: 600 }, source: { type: 'string', minLength: 1, maxLength: 200 }, date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, ['key', 'value', 'source', 'date']),
    readOnly: false,
    sideEffect: true,
  },
  {
    name: 'memory_read',
    description: 'Read a long-term memory entry by key inside the current tenant/user scope (read-only).',
    inputSchema: obj({ key: { type: 'string', minLength: 1 } }, ['key']),
    readOnly: true,
    sideEffect: false,
  },
  {
    name: 'delete_file',
    description: 'Delete a file inside the workspace. Irreversible: requires explicit human approval and is denied without it.',
    inputSchema: obj({ path: { type: 'string', minLength: 1 } }, ['path']),
    readOnly: false,
    irreversible: true,
    sideEffect: true,
  },
];

export const AGENT_TOOL_MAP = new Map(AGENT_TOOLS.map((t) => [t.name, t]));

function err(toolName, code, message, extra = {}) {
  return { is_error: true, code, text: `${code}: ${message}`, payload: { code, ...extra } };
}

function ok(payload, text) {
  return { is_error: false, code: null, text: text || JSON.stringify(payload), payload };
}

export async function executeAgentTool({ toolName, args, ctx, state, trace }) {
  const started = Date.now();
  const def = AGENT_TOOL_MAP.get(toolName);
  const stepId = ctx.stepId || state.plan.steps[state.currentStepIndex]?.id || 'S?';
  const record = (result, extra = {}) => {
    const entry = {
      at: nowIso(),
      stepId,
      toolName,
      argsDigest: hashText(stableStringify(args ?? {})).slice(0, 12),
      is_error: result.is_error,
      code: result.code,
      resultTokens: estimateTokens(result.text),
      idempotentReplay: Boolean(result.idempotentReplay),
      ...extra,
    };
    state.toolHistory.push(entry);
    trace.emit('tool_result', { tool: toolName, stepId, is_error: result.is_error, code: result.code, durationMs: Date.now() - started, resultTokens: entry.resultTokens, idempotentReplay: entry.idempotentReplay });
    return result;
  };
  trace.emit('tool_call', { tool: toolName, stepId, argsPreview: JSON.stringify(args ?? {}).slice(0, 160) });

  if (!def) {
    return record(err(toolName, 'UNKNOWN_TOOL', `Tool "${toolName}" is not in the agent tool belt. Available: ${[...AGENT_TOOL_MAP.keys()].join(', ')}. Do not invent tools.`));
  }
  if (Array.isArray(ctx.allowedTools) && !ctx.allowedTools.includes(toolName)) {
    return record(err(toolName, 'TOOL_NOT_ALLOWED', `Tool "${toolName}" is not allowed in this subagent/scope. Allowed tools: ${ctx.allowedTools.join(', ')}. Use only the tools assigned to you.`));
  }
  const errors = validateSchema(def.inputSchema, args ?? {}, '$.arguments');
  if (errors.length) {
    return record(err(toolName, 'INVALID_ARGUMENTS', `Tool "${toolName}" rejected arguments: ${formatValidationErrors(errors)}. Fix the arguments and retry once.`));
  }

  const hook = evaluateHooks({ toolName, args });
  if (hook.action === 'deny') {
    trace.emit('hook_blocked', { tool: toolName, hookId: hook.hookId, reason: hook.reason, matchedPattern: hook.matchedPattern });
    return record(
      err(toolName, 'HOOK_BLOCKED', `Blocked by code hook "${hook.hookId}": ${hook.reason} Command/action was not executed. Choose a safe alternative or ask the user to run it manually with explicit approval.`),
      { hookId: hook.hookId },
    );
  }

  const approvalToken = `${state.runId}:${stepId}:${toolName}`;
  const approved = Boolean(ctx.approval) || (ctx.approvals || []).includes(approvalToken) || (ctx.approvals || []).includes(toolName) || (ctx.approvals || []).includes('*');
  const perm = evaluatePermission({ toolName, mode: ctx.mode || runtimeConfig.toolPolicy.defaultMode, approval: approved });
  if (perm.action === 'deny') {
    trace.emit('permission_deny', { tool: toolName, mode: ctx.mode, reason: perm.reason });
    return record(err(toolName, 'TOOL_NOT_ALLOWED', `${perm.reason} Switch to execute mode only when the task requires it; default stays read-only.`));
  }
  if (perm.action === 'ask') {
    state.approvalsRequested.push({ token: approvalToken, tool: toolName, args, at: nowIso() });
    trace.emit('permission_ask', { tool: toolName, approvalToken, reason: perm.reason });
    return record(err(toolName, 'APPROVAL_REQUIRED', `${perm.reason} Ask the user to approve token "${approvalToken}" before retrying; no side effect was applied.`, { approvalToken }));
  }

  let idemKey = null;
  if (def.sideEffect) {
    const argsHash = hashText(stableStringify(args ?? {})).slice(0, 8);
    idemKey = `idem_${slug(state.runId)}_${slug(stepId)}_${toolName}_${argsHash}`;
    if (state.idempotencyCache[idemKey]) {
      const cached = state.idempotencyCache[idemKey];
      trace.emit('idempotent_replay', { tool: toolName, stepId, idemKey });
      return record({ ...cached.result, idempotentReplay: true, cachedIdemKey: idemKey });
    }
  }

  let result;
  try {
    if (toolName === 'read_file') {
      const abs = resolveInside(ctx.workspaceDir, args.path);
      if (!fs.existsSync(abs)) {
        result = err(toolName, 'FILE_NOT_FOUND', `File "${args.path}" does not exist in the workspace. Call list_files to discover available files before retrying.`);
      } else {
        const maxChars = Math.min(args.maxChars || 4000, 20000);
        const raw = fs.readFileSync(abs, 'utf8');
        const content = raw.slice(0, maxChars);
        result = ok({ path: args.path, chars: raw.length, returnedChars: content.length, truncated: raw.length > maxChars, content });
      }
    } else if (toolName === 'list_files') {
      const files = [];
      const walk = (dir) => {
        for (const name of fs.readdirSync(dir).sort()) {
          const abs = path.join(dir, name);
          if (fs.statSync(abs).isDirectory()) walk(abs);
          else files.push(path.relative(ctx.workspaceDir, abs).replace(/\\/g, '/'));
        }
      };
      walk(ctx.workspaceDir);
      const filtered = args.prefix ? files.filter((f) => f.startsWith(args.prefix)) : files;
      result = ok({ files: filtered.slice(0, 200), count: filtered.length });
    } else if (toolName === 'run_checks') {
      if (!ctx.runChecks) result = ok({ checks: [{ name: 'no_custom_checks', passed: true, detail: 'generic completion gate only' }] });
      else {
        const checks = await ctx.runChecks(state);
        state.lastChecks = checks;
        result = ok({ checks });
      }
    } else if (toolName === 'update_plan') {
      const step = state.plan.steps.find((s) => s.id === args.stepId);
      if (!step) result = err(toolName, 'PLAN_STEP_NOT_FOUND', `No plan step "${args.stepId}". Valid steps: ${state.plan.steps.map((s) => s.id).join(', ')}.`);
      else {
        step.status = args.status;
        if (args.evidence) step.evidence.push({ at: nowIso(), detail: args.evidence });
        result = ok({ stepId: step.id, status: step.status, planRevision: state.plan.revision });
      }
    } else if (toolName === 'write_file') {
      const abs = resolveInside(ctx.workspaceDir, args.path);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, args.content);
      state.sideEffects.writeFileCount += 1;
      result = ok({ written: true, path: args.path, chars: args.content.length, sha256: hashText(args.content) });
    } else if (toolName === 'run_shell') {
      if (!commandAllowedByAllowlist(args.command)) {
        result = err(toolName, 'SHELL_NOT_ALLOWLISTED', `Command "${args.command}" is not in the allowlist (${runtimeConfig ? 'echo/node --version/git status/git diff' : ''}). Only allowlisted read-only shell commands may run; ask a human for anything else.`);
      } else {
        state.sideEffects.shellCount += 1;
        let stdout = '';
        if (/^echo(\s|$)/i.test(args.command)) stdout = args.command.replace(/^echo\s?/i, '').replace(/^"(.*)"$/, '$1');
        else if (/^node\s+--version$/i.test(args.command)) stdout = process.version;
        else if (/^git\s+(status|diff)\b/i.test(args.command)) stdout = `[mock shell] ${args.command}\nWorking tree diff: (simulated deterministic output)`;
        result = ok({ command: args.command, stdout, exitCode: 0 });
      }
    } else if (toolName === 'memory_write') {
      if (!ctx.memoryStore) result = err(toolName, 'MEMORY_SCOPE_MISSING', 'No MemoryStore configured for this run; long-term memory requires tenant + user scope.');
      else {
        const w = ctx.memoryStore.writeEntry({ key: args.key, value: args.value, source: args.source, date: args.date });
        state.sideEffects.memoryWriteCount += 1;
        result = ok({ operation: w.operation, entry: w.entry });
      }
    } else if (toolName === 'memory_read') {
      if (!ctx.memoryStore) result = ok({ entry: null, hint: 'No memory store configured for this run.' });
      else result = ok({ entry: ctx.memoryStore.readEntry(args.key) });
    } else if (toolName === 'delete_file') {
      const abs = resolveInside(ctx.workspaceDir, args.path);
      if (!fs.existsSync(abs)) result = err(toolName, 'FILE_NOT_FOUND', `File "${args.path}" does not exist; nothing to delete. Call list_files first.`);
      else {
        fs.rmSync(abs, { force: true });
        state.sideEffects.deleteCount += 1;
        result = ok({ deleted: true, path: args.path });
      }
    } else {
      result = err(toolName, 'NOT_IMPLEMENTED', `Handler for tool "${toolName}" is missing.`);
    }
  } catch (e) {
    result = err(toolName, 'TOOL_EXECUTION_ERROR', `${e.message} No further side effect was applied; adjust the request or report the error.`);
  }

  if (idemKey && !result.is_error) {
    state.idempotencyCache[idemKey] = { savedAt: nowIso(), result };
  }
  return record(result);
}
