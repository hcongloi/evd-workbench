/* Host harness for the KenshoBento MCP connector:
   - real MCP client over stdio (initialize -> tools/list -> tools/call etc.)
   - host-side allow/ask/deny permission gate (model never decides permissions)
   - task-scoped tool profiles ("only the tools the task needs")
   - strict input validation before execution + repeat guard
   - parallel tool calls -> every tool_result in ONE next message with matching ids,
     failures returned as is_error with an actionable message
   - trace redaction (no credentials in logs) */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import {
  toolMcpDir,
  repoRoot,
  configs,
  getToolMap,
  resolveToolProfile,
  evaluateHostRule,
} from '../lib/config.mjs';
import { validateToolInput } from '../lib/validate.mjs';
import { hashCall, redactValue, containsSecret } from '../lib/safety.mjs';

const SERVER_SCRIPT = path.join(toolMcpDir, 'server', 'mcp-server.mjs');

export class McpClient {
  constructor({ connector = 'readonly-reviewer', env = {} } = {}) {
    this.connector = connector;
    this.seq = 0;
    this.pending = new Map();
    this.trace = [];
    this.stderrLines = [];
    this.closed = false;
    const mergedEnv = { ...process.env, MCP_CONNECTOR: connector, ...env };
    this.child = spawn(process.execPath, [SERVER_SCRIPT], {
      cwd: repoRoot,
      env: mergedEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.rl = readline.createInterface({ input: this.child.stdout, crlfDelay: Infinity });
    this.rl.on('line', (line) => {
      const raw = line.trim();
      if (!raw) return;
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        this.stderrLines.push('NON_JSON_STDOUT: ' + raw.slice(0, 200));
        return;
      }
      this.trace.push({ dir: 'in', msg });
      if (msg && msg.id !== undefined && this.pending.has(msg.id)) {
        const { resolve, reject, timer } = this.pending.get(msg.id);
        clearTimeout(timer);
        this.pending.delete(msg.id);
        if (msg.error) {
          const err = new Error(msg.error.message || 'MCP error');
          err.code = msg.error.code;
          err.data = msg.error.data;
          reject(err);
        } else resolve(msg.result);
      }
    });
    this.child.stderr.on('data', (d) => this.stderrLines.push(String(d)));
    this.child.on('exit', () => {
      this.closed = true;
      for (const { reject, timer } of this.pending.values()) {
        clearTimeout(timer);
        reject(new Error('MCP server exited before responding. Restart the client and retry once.'));
      }
      this.pending.clear();
    });
  }

  request(method, params, timeoutMs = 15000) {
    if (this.closed) return Promise.reject(new Error('MCP client is closed; cannot send request.'));
    const id = `req_${++this.seq}`;
    const msg = { jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) };
    this.trace.push({ dir: 'out', msg });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request "${method}" timed out after ${timeoutMs}ms. The server may be busy; retry transient failures with backoff.`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(JSON.stringify(msg) + '\n');
    });
  }

  notify(method, params) {
    const msg = { jsonrpc: '2.0', method, ...(params !== undefined ? { params } : {}) };
    this.trace.push({ dir: 'out', msg });
    this.child.stdin.write(JSON.stringify(msg) + '\n');
  }

  async initialize(clientInfo = { name: 'kenshobento-host', version: '1.0.0' }) {
    const result = await this.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo,
    });
    this.initializeResult = result;
    this.notify('notifications/initialized', {});
    return result;
  }

  listTools() { return this.request('tools/list', {}); }
  callTool(name, args) { return this.request('tools/call', { name, arguments: args || {} }); }
  listResources() { return this.request('resources/list', {}); }
  readResource(uri) { return this.request('resources/read', { uri }); }
  listPrompts() { return this.request('prompts/list', {}); }
  getPrompt(name, args) { return this.request('prompts/get', { name, arguments: args || {} }); }

  async close() {
    if (this.closed) return;
    try {
      this.rl.close();
      this.child.stdin.end();
      this.child.kill();
    } catch {}
    this.closed = true;
  }
}

export async function withClient(options, fn) {
  const client = new McpClient(options);
  try {
    const init = await client.initialize();
    return await fn(client, init);
  } finally {
    await client.close();
  }
}

export function exposedToolDefs(profileName) {
  const all = [...getToolMap().values()];
  if (!profileName) return all;
  const profile = resolveToolProfile(profileName);
  const allowed = new Set(profile.tools);
  return all.filter((t) => allowed.has(t.name));
}

function errorBlock(call, message, code, extra = {}) {
  return {
    block: {
      type: 'tool_result',
      tool_use_id: call.id,
      is_error: true,
      content: [{ type: 'text', text: `${code}: ${message}` }],
    },
    meta: { callId: call.id, tool: call.name, outcome: 'error', code, ...extra },
  };
}

function successBlock(call, result) {
  return {
    block: {
      type: 'tool_result',
      tool_use_id: call.id,
      is_error: false,
      content: Array.isArray(result?.content) ? result.content : [{ type: 'text', text: JSON.stringify(result ?? {}) }],
    },
    meta: { callId: call.id, tool: call.name, outcome: 'ok', auditId: result?._meta?.auditId || null },
  };
}

function serverErrorBlock(call, result) {
  const code = result?.structuredContent?.code || 'TOOL_ERROR';
  const text = Array.isArray(result?.content)
    ? result.content.map((c) => c.text || '').join('\n')
    : String(result?.content ?? 'Tool failed without a message.');
  return {
    block: { type: 'tool_result', tool_use_id: call.id, is_error: true, content: [{ type: 'text', text: text.startsWith(code + ':') ? text : `${code}: ${text}` }] },
    meta: { callId: call.id, tool: call.name, outcome: 'error', code, auditId: result?._meta?.auditId || null },
  };
}

async function runOneCall(client, call, opts) {
  const toolsMap = getToolMap();
  const toolDef = toolsMap.get(call.name);
  const exposed = opts.profile ? resolveToolProfile(opts.profile) : null;
  const exposedSet = exposed ? new Set(exposed.tools) : null;
  const events = opts.events || [];
  const pushEvent = (e) => events.push({ callId: call.id, tool: call.name, ...e });

  if (!toolDef) {
    pushEvent({ type: 'host_validation', result: 'reject_unknown_tool' });
    return errorBlock(
      call,
      `Tool "${call.name}" is not a known tool. Available tools: ${[...toolsMap.keys()].join(', ')}. Do not invent tool names.`,
      'UNKNOWN_TOOL',
    );
  }
  if (exposedSet && !exposedSet.has(call.name)) {
    pushEvent({ type: 'tool_profile', result: 'rejected_not_in_profile', profile: opts.profile });
    return errorBlock(
      call,
      `Tool "${call.name}" is not exposed in task profile "${opts.profile}" (allowed: ${[...exposedSet].join(', ')}). Only tools required by the current task are exposed; use one of the allowed tools.`,
      'TOOL_NOT_IN_TASK_PROFILE',
    );
  }

  const rule = evaluateHostRule(call.name);
  pushEvent({ type: 'permission_rule', tool: call.name, action: rule.action, reason: rule.reason });
  if (rule.action === 'deny') {
    pushEvent({ type: 'permission_decision', result: 'denied', rule: 'deny' });
    return errorBlock(
      call,
      `Tool "${call.name}" is denied by host permission policy: ${rule.reason} No request was sent to the MCP server and no data was changed.`,
      'PERMISSION_DENIED',
      { rule: 'deny' },
    );
  }
  if (rule.action === 'ask') {
    const approvals = opts.approvals || [];
    const approved = approvals.includes(call.id) || approvals.includes(`${call.name}`) || approvals.includes('*');
    if (!approved) {
      pushEvent({ type: 'permission_decision', result: 'approval_required', rule: 'ask' });
      return errorBlock(
        call,
        `Tool "${call.name}" requires explicit human approval before execution (host rule: ask — ${rule.reason}). No request was sent to the MCP server. Ask the user to approve this call (id "${call.id}") before retrying; do not retry without approval.`,
        'APPROVAL_REQUIRED',
        { rule: 'ask' },
      );
    }
    pushEvent({ type: 'permission_decision', result: 'approved', rule: 'ask', approvedBy: 'human' });
  } else {
    pushEvent({ type: 'permission_decision', result: 'allowed', rule: 'allow' });
  }

  const repeatKey = hashCall(call.name, call.arguments || {});
  const count = (opts.repeatCounts.get(repeatKey) || 0) + 1;
  opts.repeatCounts.set(repeatKey, count);
  const maxIdentical = opts.repeatLimit ?? configs.permissions.repeatGuard.maxIdenticalCalls ?? 3;
  if (count > maxIdentical) {
    pushEvent({ type: 'repeat_guard', result: 'rejected', count, maxIdentical, hash: repeatKey });
    return errorBlock(
      call,
      `Identical call ${call.name} with the same arguments was attempted ${count} times (limit ${maxIdentical}). The host rejected it to stop an infinite loop; change inputs/approach or report the blocker instead of retrying.`,
      'LOOP_GUARD',
      { rule: 'repeat_guard' },
    );
  }

  const validation = validateToolInput(toolDef, call.arguments);
  if (!validation.ok) {
    pushEvent({ type: 'host_validation', result: 'invalid_arguments', errors: validation.errors.length });
    return errorBlock(call, validation.message.replace(/^INVALID_ARGUMENTS:\s*/, ''), 'INVALID_ARGUMENTS');
  }

  let result;
  try {
    result = await client.callTool(call.name, call.arguments || {});
  } catch (e) {
    pushEvent({ type: 'server_call', result: 'transport_error', error: e.message });
    return errorBlock(
      call,
      `MCP transport/server error while calling "${call.name}": ${e.message} The call may be retried once with the same idempotencyKey for writes; transient retries use exponential backoff (max 3).`,
      'SERVER_UNAVAILABLE',
    );
  }
  const isError = Boolean(result?.isError);
  pushEvent({
    type: 'server_call',
    result: isError ? 'is_error' : 'ok',
    auditId: result?._meta?.auditId || null,
    code: result?.structuredContent?.code || null,
  });
  return isError ? serverErrorBlock(call, result) : successBlock(call, result);
}

/**
 * Execute a batch of model tool_use calls (parallel) and return ONE next message
 * containing every tool_result with matching tool_use_id, in input order.
 */
export async function executeToolCalls(client, calls, options = {}) {
  const opts = {
    profile: options.profile || null,
    approvals: options.approvals || [],
    repeatCounts: options.repeatCounts || new Map(),
    repeatLimit: options.repeatLimit,
    events: options.events || [],
  };
  const records = await Promise.all(calls.map((call) => runOneCall(client, call, opts)));
  const nextMessage = {
    role: 'user',
    content: records.map((r) => r.block),
  };
  return {
    nextMessage,
    details: records.map((r) => r.meta),
    events: opts.events,
    repeatCounts: opts.repeatCounts,
  };
}

export function sanitizeTraceRecord(record, extraSecrets = []) {
  const redacted = redactValue(record, extraSecrets);
  if (containsSecret(JSON.stringify(redacted), extraSecrets)) {
    throw new Error('Trace redaction failed: a credential pattern remained after redaction.');
  }
  return redacted;
}

export function ensureEvidenceDir() {
  const dir = path.join(toolMcpDir, 'evidence');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
