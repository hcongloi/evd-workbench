import path from 'node:path';
import fs from 'node:fs';
import { agentDir, repoRoot, ensureDir, writeEvidence, estimateTokens } from '../lib/util.mjs';
import { createState, createPlan } from '../lib/plan.mjs';
import { createTrace } from '../lib/trace.mjs';
import { executeAgentTool } from '../lib/tools.mjs';
import { MemoryStore } from '../lib/memory.mjs';

const lines = [];
const log = (s = '') => {
  lines.push(s);
  console.log('[memory] ' + s);
};
const J = (v) => JSON.stringify(v, null, 2);
const root = path.join(agentDir, 'evidence/memory-demo');
fs.rmSync(root, { recursive: true, force: true });
ensureDir(root);
const ws = path.join(repoRoot, '.work/agent-demos/memory-ws');
ensureDir(ws);
const mem = new MemoryStore({ rootDir: root, tenant: 'tenant-a', user: 'tester-1' });
const state = createState({ runId: 'run_memory_demo', traceId: 'trace_memory_demo', taskId: 'G4-13', goal: 'memory demo', plan: createPlan({ goal: 'memory demo', steps: [{ id: 'S1', title: 'Memory ops', done_when: { kind: 'always' } }] }) });
const trace = createTrace({ traceDir: path.join(repoRoot, '.work/agent-traces'), traceId: 'trace_memory_demo', runId: 'run_memory_demo', taskId: 'G4-13' });
const ctx = { workspaceDir: ws, mode: 'execute', approvals: [], stepId: 'S1', memoryStore: mem, tenant: 'tenant-a', user: 'tester-1' };

const r1 = await executeAgentTool({ toolName: 'memory_write', args: { key: 'login_fix_decision', value: 'Search count fix verified; keep glossary term 受入テスト keep_as_is', source: 'agent/evidence/a03-agent-eval.md', date: '2026-12-31' }, ctx, state, trace });
const r2 = await executeAgentTool({ toolName: 'memory_write', args: { key: 'login_fix_decision', value: 'Search count fix verified and regression passed; keep glossary term 受入テスト keep_as_is', source: 'agent/evidence/a03-agent-eval.md#EVAL-01', date: '2026-12-31' }, ctx, state, trace });
const r3 = await executeAgentTool({ toolName: 'memory_read', args: { key: 'login_fix_decision' }, ctx, state, trace });
const r4 = await executeAgentTool({ toolName: 'memory_write', args: { key: 'leak_attempt', value: 'tok_secret_should_never_be_stored_123456', source: 'tool-output', date: '2026-12-31' }, ctx, state, trace });
const store2 = new MemoryStore({ rootDir: root, tenant: 'tenant-b', user: 'tester-2' });
store2.writeEntry({ key: 'tenant_b_note', value: 'tenant-b-only note', source: 'test', date: '2026-12-31' });

log('== Memory tools demo (G4 #13 / AG08) ==');
log('scope tenant-a/tester-1 file: agent/evidence/memory-demo/tenant-a/tester-1.json');
log(`write1: is_error=${r1.is_error} operation=${r1.payload?.operation} version=${r1.payload?.entry?.version}`);
log(`write2 (same key update): is_error=${r2.is_error} operation=${r2.payload?.operation} version=${r2.payload?.entry?.version} entries=${mem.listEntries().length}`);
log(`read: entry=${J(r3.payload?.entry)}`);
log(`secret write attempt: is_error=${r4.is_error} code=${r4.code} message=${r4.text.slice(0, 180)}`);
log(`entries after secret attempt: ${mem.listEntries().length}`);
log(`tenant-b entries: ${store2.listEntries().length} (tenant-a sees tenant-b? ${Boolean(mem.readEntry('tenant_b_note'))})`);
log(`file contents present: ${fs.existsSync(path.join(root, 'tenant-a/tester-1.json'))}`);
const entryAfter = mem.readEntry('login_fix_decision');
const ok = r1.is_error === false && r1.payload.operation === 'insert' && r2.is_error === false && r2.payload.operation === 'update' && r2.payload.entry.version === 2 && mem.listEntries().length === 1 && r3.payload.entry.value.includes('regression passed') && r4.is_error === true && r4.code === 'HOOK_BLOCKED' && mem.listEntries().length === 1 && store2.listEntries().length === 1 && !mem.readEntry('tenant_b_note') && entryAfter.source.includes('a03-agent-eval') && entryAfter.date === '2026-12-31';
log('RESULT: ' + (ok ? 'memory scoped per tenant/user; update in place with source+date; credentials blocked; no tenant leakage.' : 'ASSERTION FAILED'));
writeEvidence('memory-demo.log', lines.join('\n'));
writeEvidence('memory-demo.json', { scope: 'tenant-a/tester-1', firstWrite: r1.payload, updateWrite: r2.payload, readBack: r3.payload, credentialAttempt: { is_error: r4.is_error, code: r4.code, text: r4.text }, entriesCountAfter: mem.listEntries().length, tenantBEntries: store2.listEntries().length, files: ['agent/evidence/memory-demo/tenant-a/tester-1.json', 'agent/evidence/memory-demo/tenant-b/tester-2.json'] });
if (!ok) throw new Error('memory demo assertion failed');
console.log('MEMORY_DEMO_OK');
