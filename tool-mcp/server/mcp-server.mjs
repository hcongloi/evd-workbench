#!/usr/bin/env node
/* KenshoBento Tool & MCP server — stdio transport, JSON-RPC 2.0.
   Implements server primitives: tools, resources, prompts; server-side scope enforcement;
   idempotency for writes; strict input validation; actionable errors. */
import readline from 'node:readline';
import crypto from 'node:crypto';
import { configs, getConnector, loadToolSchemas, loadData, loadRequirementResource } from '../lib/config.mjs';
import { validateToolInput } from '../lib/validate.mjs';

const PROTOCOL_VERSION = '2025-06-18';
const SERVER_INFO = { name: 'kenshobento-tool-mcp', version: '1.0.0' };

const connector = getConnector(process.env.MCP_CONNECTOR || configs.connectors.defaultConnector);
const scopes = new Set(connector.scopes);
const tools = loadToolSchemas();
const toolMap = new Map(tools.map((t) => [t.name, t]));

const db = {
  testcases: loadData('testcases'),
  issues: loadData('issues'),
  glossary: loadData('glossary'),
};
const idempotent = new Map();
let auditSeq = 0;
const auditLog = [];

function audit(event) {
  auditSeq += 1;
  const id = 'aud_' + String(auditSeq).padStart(4, '0') + '_' + crypto.randomBytes(3).toString('hex');
  auditLog.push({ auditId: id, ts: new Date().toISOString(), connector: connector.name, ...event });
  return id;
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function ok(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function rpcError(id, code, message, data) {
  send({ jsonrpc: '2.0', id, error: { code, message, ...(data ? { data } : {}) } });
}

function toolOk(payload, auditId) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    structuredContent: payload,
    isError: false,
    _meta: { auditId },
  };
}

function toolError(code, message, extra = {}) {
  const auditId = audit({ outcome: 'error', code, tool: extra.tool, detail: message });
  return {
    content: [{ type: 'text', text: `${message} Audit: ${auditId}` }],
    structuredContent: { code, tool: extra.tool || null, ...extra.detail },
    isError: true,
    _meta: { auditId },
  };
}

function exposedTools() {
  return tools.filter((t) => t.requiredScopes.every((s) => scopes.has(s)));
}

function missingScopes(tool) {
  return tool.requiredScopes.filter((s) => !scopes.has(s));
}

const resourceDefs = [
  {
    uri: 'kenshobento://requirements/REQ-EW-101',
    name: 'REQ-EW-101 — Testcase import',
    description: 'Requirement mock document (import testcase from Excel/CSV).',
    mimeType: 'text/markdown',
  },
  {
    uri: 'kenshobento://testcases/progress',
    name: 'Testcase progress summary',
    description: 'Current counts of testcases by status and module.',
    mimeType: 'application/json',
  },
  {
    uri: 'kenshobento://glossary/terms',
    name: 'JP→VI glossary terms',
    description: 'Project glossary terms with keep_as_is and note.',
    mimeType: 'application/json',
  },
];

const promptDefs = [
  {
    name: 'bug_triage_summary',
    description: 'Draft a short triage summary for a bug ticket using lookup_issue_status.',
    arguments: [{ name: 'ticketId', description: 'Bug ticket ID in BUG-NNN format', required: true }],
  },
  {
    name: 'testcase_update_note',
    description: 'Draft a concise note for a testcase status update.',
    arguments: [
      { name: 'tcId', description: 'Readable testcase ID such as TC_UT_003', required: true },
      { name: 'status', description: 'New status', required: true },
    ],
  },
  {
    name: 'glossary_lookup_helper',
    description: 'Ask for a JP→VI glossary explanation using search_glossary.',
    arguments: [{ name: 'term', description: 'Japanese or Vietnamese term fragment', required: true }],
  },
];

function paginate(items, offset, limit) {
  const page = items.slice(offset, offset + limit);
  const nextOffset = offset + page.length;
  const nextCursor = nextOffset < items.length ? Buffer.from(JSON.stringify({ offset: nextOffset })).toString('base64url') : null;
  return { page, nextCursor };
}

function decodeCursor(cursor) {
  if (cursor === undefined || cursor === null) return 0;
  try {
    const parsed = JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8'));
    if (Number.isInteger(parsed.offset) && parsed.offset >= 0) return parsed.offset;
  } catch {}
  return -1;
}

function progressSummary() {
  const counts = {};
  const byModule = {};
  for (const tc of db.testcases) {
    counts[tc.status] = (counts[tc.status] || 0) + 1;
    byModule[tc.module] = byModule[tc.module] || {};
    byModule[tc.module][tc.status] = (byModule[tc.module][tc.status] || 0) + 1;
  }
  return { total: db.testcases.length, counts, byModule };
}

function callTool(name, args) {
  const tool = toolMap.get(name);
  if (!tool) {
    return toolError(
      'UNKNOWN_TOOL',
      `UNKNOWN_TOOL: "${name}" is not an available tool. Available tools: ${[...toolMap.keys()].join(', ')}. Choose one of those tools or answer without a tool.`,
      { tool: name },
    );
  }
  if (!tool.requiredScopes.every((s) => scopes.has(s))) {
    const missing = missingScopes(tool);
    return toolError(
      'PERMISSION_DENIED',
      `PERMISSION_DENIED: Tool "${name}" requires scope "${missing.join(', ')}" but connector "${connector.name}" has only [${[...scopes].join(', ')}]. The call was rejected by the server; no data was changed. Do not retry blindly; ask a human with the required role to perform this action if needed.`,
      { tool: name, detail: { missingScopes: missing, connector: connector.name } },
    );
  }
  const validation = validateToolInput(tool, args);
  if (!validation.ok) {
    return toolError('INVALID_ARGUMENTS', validation.message, {
      tool: name,
      detail: { errors: validation.errors.map((e) => ({ path: e.path, keyword: e.keyword })) },
    });
  }

  const a = args || {};
  if (name === 'lookup_issue_status') {
    const issue = db.issues.find((i) => i.ticketId === a.ticketId);
    if (!issue) {
      const ids = db.issues.map((i) => i.ticketId);
      return toolError(
        'ISSUE_NOT_FOUND',
        `ISSUE_NOT_FOUND: No bug ticket "${a.ticketId}" exists. Use an existing BUG-NNN ID (${ids.join(', ')}). Verify the ID with the user; do not invent ticket IDs.`,
        { tool: name, detail: { ticketId: a.ticketId, validExamples: ids.slice(0, 3) } },
      );
    }
    return toolOk({ ticketId: issue.ticketId, status: issue.status, severity: issue.severity, assignee: issue.assignee, relatedTcId: issue.relatedTcId, summary: issue.summary, updatedAt: issue.updatedAt });
  }

  if (name === 'search_testcases') {
    const offset = decodeCursor(a.cursor);
    if (offset < 0) {
      return toolError(
        'INVALID_CURSOR',
        `INVALID_CURSOR: The cursor was not produced by search_testcases. Omit cursor to start from page 1, or pass the opaque nextCursor from the previous result.`,
        { tool: name, detail: { cursor: String(a.cursor ?? '').slice(0, 80) } },
      );
    }
    const limit = a.limit ?? 5;
    const q = String(a.query || '').trim().toLowerCase();
    const list = db.testcases.filter((tc) => {
      if (a.module && tc.module.toLowerCase() !== String(a.module).toLowerCase()) return false;
      if (a.type && tc.type !== a.type) return false;
      if (a.status && tc.status !== a.status) return false;
      if (q) {
        const hay = `${tc.id} ${tc.module} ${tc.steps} ${tc.expected} ${tc.note}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const { page, nextCursor } = paginate(list, offset, limit);
    const payload = {
      items: page.map((tc) => ({ id: tc.id, module: tc.module, type: tc.type, status: tc.status })),
      total: list.length,
      returned: page.length,
      limit,
      nextCursor,
      truncated: Boolean(nextCursor),
      hint: nextCursor
        ? 'More results exist. Call search_testcases again with cursor=nextCursor to get the next page; do not raise limit beyond 20.'
        : 'This is the last page (nextCursor=null).',
    };
    return toolOk(payload);
  }

  if (name === 'get_testcase') {
    const tc = db.testcases.find((t) => t.id === a.tcId);
    if (!tc) {
      const examples = db.testcases.slice(0, 3).map((t) => t.id);
      return toolError(
        'TESTCASE_NOT_FOUND',
        `TESTCASE_NOT_FOUND: No testcase with id "${a.tcId}". Examples of valid IDs: ${examples.join(', ')}. If you only have a keyword or module, call search_testcases first; do not guess IDs.`,
        { tool: name, detail: { tcId: a.tcId, validExamples: examples } },
      );
    }
    return toolOk({
      id: tc.id,
      module: tc.module,
      type: tc.type,
      status: tc.status,
      steps: tc.steps,
      expected: tc.expected,
      note: tc.note,
    });
  }

  if (name === 'search_glossary') {
    const q = String(a.query || '').trim();
    const ql = q.toLowerCase();
    const matches = db.glossary.filter(
      (g) => g.term_ja.includes(q) || g.term_vi.toLowerCase().includes(ql) || String(g.note || '').toLowerCase().includes(ql),
    );
    const limit = a.limit ?? 5;
    const page = matches.slice(0, limit);
    const payload = {
      query: q,
      items: page,
      total: matches.length,
      returned: page.length,
      truncated: page.length < matches.length,
    };
    if (!matches.length) {
      payload.hint = `No glossary terms matched "${q}". Try a shorter fragment (e.g. the Japanese term or the Vietnamese meaning); do not invent a translation.`;
    }
    return toolOk(payload);
  }

  if (name === 'update_testcase_status') {
    const idemKey = `${name}:${a.idempotencyKey}`;
    if (idempotent.has(idemKey)) {
      const prev = idempotent.get(idemKey);
      if (prev.argsKey !== `${a.tcId}:${a.status}:${a.note ?? ''}`) {
        return toolError(
          'IDEMPOTENCY_KEY_REUSED',
          `IDEMPOTENCY_KEY_REUSED: This idempotencyKey was already used with different arguments. Reuse the original arguments for a retry, or generate a new idem_ key for a new change; no change was applied.`,
          { tool: name, detail: { idempotencyKey: a.idempotencyKey } },
        );
      }
      return toolOk({ ...prev.result, idempotentReplay: true, message: 'Replayed the stored result for this idempotencyKey; no duplicate side effect was applied.' });
    }
    if (a.status === 'fail' && !String(a.note || '').trim()) {
      return toolError(
        'NOTE_REQUIRED',
        'NOTE_REQUIRED: status "fail" requires a non-empty note explaining the failure. No status was changed. Pass note with the reason and retry with the same idempotencyKey.',
        { tool: name, detail: { tcId: a.tcId, status: a.status } },
      );
    }
    const tc = db.testcases.find((t) => t.id === a.tcId);
    if (!tc) {
      return toolError(
        'TESTCASE_NOT_FOUND',
        `TESTCASE_NOT_FOUND: No testcase with id "${a.tcId}". Call search_testcases first and use a returned ID; no status was changed.`,
        { tool: name, detail: { tcId: a.tcId } },
      );
    }
    tc.status = a.status;
    if (a.note !== undefined) tc.note = a.note;
    tc.updatedAt = new Date().toISOString();
    const result = {
      tcId: tc.id,
      status: tc.status,
      note: tc.note,
      updatedAt: tc.updatedAt,
      idempotencyKey: a.idempotencyKey,
      idempotentReplay: false,
    };
    idempotent.set(idemKey, { argsKey: `${a.tcId}:${a.status}:${a.note ?? ''}`, result });
    return toolOk(result);
  }

  if (name === 'delete_testcase') {
    const idemKey = `${name}:${a.idempotencyKey}`;
    if (idempotent.has(idemKey)) {
      return toolOk({ ...idempotent.get(idemKey).result, idempotentReplay: true });
    }
    const idx = db.testcases.findIndex((t) => t.id === a.tcId);
    if (idx < 0) {
      return toolError(
        'TESTCASE_NOT_FOUND',
        `TESTCASE_NOT_FOUND: No testcase with id "${a.tcId}". Nothing was deleted; call search_testcases first.`,
        { tool: name, detail: { tcId: a.tcId } },
      );
    }
    db.testcases.splice(idx, 1);
    const result = { deleted: true, tcId: a.tcId, remaining: db.testcases.length, idempotencyKey: a.idempotencyKey };
    idempotent.set(idemKey, { argsKey: `${a.tcId}`, result });
    return toolOk(result);
  }

  return toolError('NOT_IMPLEMENTED', `NOT_IMPLEMENTED: Handler for "${name}" is missing on the server.`, { tool: name });
}

function readResource(uri) {
  if (uri === 'kenshobento://testcases/progress') {
    return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(progressSummary(), null, 2) }] };
  }
  if (uri === 'kenshobento://glossary/terms') {
    return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(db.glossary, null, 2) }] };
  }
  if (uri === 'kenshobento://requirements/REQ-EW-101') {
    const text = loadRequirementResource('REQ-EW-101');
    if (text) return { contents: [{ uri, mimeType: 'text/markdown', text }] };
  }
  rpcErrorThrow(-32602, `Unknown resource URI "${uri}". Available resources: ${resourceDefs.map((r) => r.uri).join(', ')}. Use resources/list to discover valid URIs.`);
}

function rpcErrorThrow(code, message) {
  const err = new Error(message);
  err.rpcCode = code;
  throw err;
}

function getPrompt(name, args) {
  const a = args || {};
  if (name === 'bug_triage_summary') {
    if (!/^BUG-\d{3}$/.test(String(a.ticketId || ''))) {
      rpcErrorThrow(-32602, `Prompt "bug_triage_summary" requires ticketId in BUG-NNN format (got ${JSON.stringify(a.ticketId)}). Example: BUG-001.`);
    }
    return {
      description: 'Draft a short triage summary for a bug ticket.',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Call lookup_issue_status with ticketId "${a.ticketId}", then summarize status, severity, assignee and related testcase in 2 bullets. Do not guess fields.`,
          },
        },
      ],
    };
  }
  if (name === 'testcase_update_note') {
    return {
      description: 'Draft a concise note for a testcase status update.',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Write a short progress note (max 80 chars) for testcase ${a.tcId} changed to status ${a.status}. Include the reason if status is fail.`,
          },
        },
      ],
    };
  }
  if (name === 'glossary_lookup_helper') {
    return {
      description: 'Ask for a JP→VI glossary explanation.',
      messages: [
        {
          role: 'user',
          content: { type: 'text', text: `Call search_glossary with query "${a.term}" and explain the best matching term; mark keep_as_is terms clearly.` },
        },
      ],
    };
  }
  rpcErrorThrow(-32602, `Unknown prompt "${name}". Available prompts: ${promptDefs.map((p) => p.name).join(', ')}.`);
}

async function handleRequest(method, params) {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
          prompts: { listChanged: false },
        },
        serverInfo: SERVER_INFO,
        instructions: `KenshoBento QA tool server. Connector "${connector.name}" scopes: ${[...scopes].join(', ')}. Tools are strictly validated; denied calls return isError with actionable reason.`,
      };
    case 'ping':
      return {};
    case 'tools/list':
      return {
        tools: exposedTools().map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: t.annotations,
          strict: t.strict,
        })),
      };
    case 'tools/call': {
      const p = params || {};
      const result = callTool(p.name, p.arguments);
      return result;
    }
    case 'resources/list':
      return { resources: resourceDefs };
    case 'resources/read':
      return readResource((params || {}).uri);
    case 'prompts/list':
      return { prompts: promptDefs };
    case 'prompts/get':
      return getPrompt((params || {}).name, (params || {}).arguments);
    default:
      rpcErrorThrow(-32601, `Method not found: ${method}. Supported methods: initialize, ping, tools/list, tools/call, resources/list, resources/read, prompts/list, prompts/get.`);
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  const raw = line.trim();
  if (!raw) return;
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch (e) {
    rpcError(null, -32700, `Parse error: incoming message was not valid JSON (${e.message}). Send one JSON-RPC request per line.`);
    return;
  }
  const { id, method, params } = msg || {};
  if (method === undefined) {
    rpcError(id ?? null, -32600, 'Invalid Request: missing "method" field.');
    return;
  }
  const isNotification = id === undefined || id === null;
  if (isNotification) {
    if (method === 'notifications/initialized' || method === 'notifications/cancelled') return;
    return;
  }
  try {
    const result = await handleRequest(method, params);
    if (method === 'tools/call') {
      const toolName = params?.name;
      const entry = result?._meta?.auditId;
      if (!entry) {
        result._meta = { auditId: audit({ outcome: result?.isError ? 'error' : 'ok', tool: toolName, method: 'tools/call' }) };
      }
      ok(id, result);
    } else {
      ok(id, result);
    }
  } catch (e) {
    rpcError(id, e.rpcCode || -32603, e.message || String(e));
  }
});
