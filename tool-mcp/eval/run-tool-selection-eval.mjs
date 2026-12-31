#!/usr/bin/env node
/* Measure tool-selection accuracy on the labelled set (G3 #4).
   Requires --run and ALLOW_MODEL_CALLS=1 (no model calls otherwise).
   Uses only Node builtins; writes evidence/g3-tool-selection-eval.{json,md}. */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { repoRoot, readJson, loadToolSchemas, writeEvidence } from '../lib/config.mjs';
import { validateToolInput } from '../lib/validate.mjs';

const args = process.argv.slice(2);
if (!args.includes('--run') || process.env.ALLOW_MODEL_CALLS !== '1') {
  console.error('Refused: this evaluation calls the model. Re-run with --run and ALLOW_MODEL_CALLS=1.');
  process.exit(2);
}
const argVal = (name, fallback) => {
  const prefix = `--${name}=`;
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
};
const MODEL = argVal('model', process.env.EVAL_MODEL || 'deepseek/deepseek-v4.1-flash');
const EFFORT = argVal('effort', process.env.EVAL_EFFORT || 'low');
const CMDC = process.env.CMDC_BIN || 'cmdc';

const dataset = readJson('eval/tool-selection-cases.json');
const tools = loadToolSchemas();
const toolMap = new Map(tools.map((t) => [t.name, t]));
const cases = dataset.cases;

function buildPrompt() {
  const catalog = JSON.stringify(
    tools.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
      requiredScopes: t.requiredScopes,
      annotations: t.annotations,
    })),
    null,
    2,
  );
  const messages = JSON.stringify(cases.map((c) => ({ id: c.id, prompt: c.prompt })), null, 2);
  return `<system>
Bạn là tool router cho KenshoBento QA tool server (MCP). Với mỗi tin nhắn người dùng, chọn đúng một tool từ <tool_catalog> hoặc null nếu không cần tool.
Quy tắc:
1. Chỉ dùng tên tool có trong catalog; không bịa tool hoặc field ngoài inputSchema (additionalProperties=false).
2. arguments phải thỏa inputSchema: đúng type, required, enum, pattern, min/max; field không được khai báo trong schema thì bỏ.
3. Với update_testcase_status và delete_testcase: bắt buộc có idempotencyKey tạo mới, dạng idem_<8-64 ký tự an toàn>, ví dụ "idem_c14_update_tc". Với status "fail" phải có note không rỗng. Với delete_testcase phải có confirm=true.
4. Nếu người dùng đã nêu rõ note/ghi chú hoặc lý do, chép đúng nội dung đó vào note (giữ nguyên tiếng Việt/Nhật). Nếu không nêu note thì bỏ field note.
5. Với lookup_issue_status/get_testcase/search_testcases/search_glossary: chỉ dùng đúng giá trị người dùng đưa ra hoặc suy ra chắc chắn từ câu (module/type/status/limit). Không tự bịa ID.
6. Chỉ chọn null khi không cần gọi tool: chào hỏi, lý thuyết, tính toán, email, kiến thức ngoài domain QA/testcase/bug/glossary.
7. Mỗi object trả đúng shape {"id":"C01","tool":"tool_name"|null,"arguments":{...}}.
</system>

<tool_catalog>
${catalog}
</tool_catalog>

<user_messages>
${messages}
</user_messages>

<question>
Trả về đúng một JSON array, đủ ${cases.length} object theo đúng thứ tự id C01..C${String(cases.length).padStart(2, '0')}, không markdown fence, không giải thích. Chỉ trả JSON.
</question>`;
}

function extractJson(text) {
  let raw = String(text ?? '').replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').replace(/^\uFEFF/, '').trim();
  const fence = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) raw = fence[1].trim();
  const candidates = [raw];
  const a = raw.indexOf('[');
  const b = raw.lastIndexOf(']');
  if (a >= 0 && b > a) candidates.push(raw.slice(a, b + 1));
  for (const c of candidates) {
    try {
      return { ok: true, json: JSON.parse(c) };
    } catch {}
  }
  return { ok: false, error: 'no JSON array found' };
}

function callCli(prompt) {
  return new Promise((resolve) => {
    const started = Date.now();
    const cmd = /\s/.test(CMDC) && !CMDC.startsWith('"') ? `"${CMDC}"` : CMDC;
    const child = spawn(cmd, ['-p', '--skip-onboarding', '--no-skills', '-m', MODEL, '--effort', EFFORT], {
      cwd: repoRoot,
      shell: true,
      windowsHide: true,
    });
    const out = [];
    const err = [];
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      resolve({ ok: false, code: -1, text: '', stderr: 'timeout', durationMs: Date.now() - started });
    }, 300000);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ ok: false, code: -1, text: '', stderr: String(e), durationMs: Date.now() - started });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        ok: code === 0,
        code,
        text: Buffer.concat(out).toString('utf8').trim(),
        stderr: Buffer.concat(err).toString('utf8').trim(),
        durationMs: Date.now() - started,
      });
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

function normaliseVal(v) {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean' || v === null) return v;
  if (Array.isArray(v)) return v.map(normaliseVal);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, normaliseVal(x)]));
  return v;
}

function scorePrediction(c, pred) {
  const expectedTool = c.expectedTool;
  const tool = pred?.tool ?? null;
  const args = pred?.arguments && typeof pred.arguments === 'object' && !Array.isArray(pred.arguments) ? pred.arguments : {};
  const toolCorrect = tool === expectedTool;
  let schemaValid = true;
  let argErrors = [];
  if (tool !== null) {
    const def = toolMap.get(tool);
    if (!def) {
      schemaValid = false;
      argErrors = [{ path: '$', message: `unknown tool "${tool}"` }];
    } else {
      const v = validateToolInput(def, args);
      schemaValid = v.ok;
      argErrors = v.errors;
      if (tool === 'update_testcase_status' && args.status === 'fail' && !String(args.note || '').trim()) {
        schemaValid = false;
        argErrors.push({ path: '$.note', message: 'note is required when status=fail' });
      }
    }
  } else if (Object.keys(args).length > 0) {
    schemaValid = false;
    argErrors.push({ path: '$', message: 'tool=null must have empty arguments' });
  }
  let expectedArgMatch = false;
  if (toolCorrect && expectedTool !== null) {
    const exp = c.expectedArgs || {};
    const got = normaliseVal(args);
    expectedArgMatch = Object.entries(exp).every(([k, v]) => JSON.stringify(got[k]) === JSON.stringify(normaliseVal(v)));
  }
  return { toolCorrect, schemaValid, expectedArgMatch, args, argErrors };
}

const prompt = buildPrompt();
console.log(`[tool-selection-eval] model=${MODEL} effort=${EFFORT} cases=${cases.length} tools=${tools.length}`);
const attempts = [];
let validOutput = null;
for (let attempt = 1; attempt <= 2; attempt++) {
  const current =
    attempt === 1
      ? prompt
      : `${prompt}\n\n<validation_error>Lần trước output không đúng: cần JSON array đủ ${cases.length} id theo thứ tự, mỗi object có id, tool (string hoặc null) và arguments (object). Chỉ trả JSON array.</validation_error>`;
  const res = await callCli(current);
  const parsed = res.ok ? extractJson(res.text) : { ok: false, error: res.stderr || `exit ${res.code}` };
  const valid =
    parsed.ok &&
    Array.isArray(parsed.json) &&
    parsed.json.length === cases.length &&
    cases.every((c, i) => parsed.json[i]?.id === c.id && (parsed.json[i].tool === null || typeof parsed.json[i].tool === 'string') && parsed.json[i].arguments && typeof parsed.json[i].arguments === 'object');
  attempts.push({ attempt, ok: res.ok, code: res.code, durationMs: res.durationMs, parseOk: parsed.ok, valid, raw: res.text, stderr: res.stderr });
  console.log(`  attempt ${attempt}: exit=${res.code} parseOk=${parsed.ok} validShape=${valid} durationMs=${res.durationMs}`);
  if (valid) {
    validOutput = parsed.json;
    break;
  }
}

if (!validOutput) {
  writeEvidence(
    'g3-tool-selection-eval.json',
    JSON.stringify({ task: 'G3 #4 tool-selection accuracy', generatedAt: new Date().toISOString(), model: MODEL, effort: EFFORT, error: 'invalid model output after 2 attempts', attempts }, null, 2),
  );
  console.error('ERROR: invalid model output after 2 attempts');
  process.exit(1);
}

const preds = new Map(validOutput.map((p) => [p.id, p]));
const rows = cases.map((c) => {
  const pred = preds.get(c.id);
  const s = scorePrediction(c, pred);
  return {
    id: c.id,
    group: c.group,
    prompt: c.prompt,
    expectedTool: c.expectedTool,
    predictedTool: pred.tool ?? null,
    arguments: s.args,
    expectedArgs: c.expectedArgs,
    toolCorrect: s.toolCorrect,
    schemaValid: s.schemaValid,
    expectedArgMatch: s.expectedArgMatch,
    argErrors: s.argErrors,
  };
});

const total = cases.length;
const toolCorrectCount = rows.filter((r) => r.toolCorrect).length;
const predictedToolRows = rows.filter((r) => r.predictedTool !== null);
const schemaValidCount = predictedToolRows.filter((r) => r.schemaValid).length;
const toolGroupCases = rows.filter((r) => r.group === 'tool');
const argMatchCount = toolGroupCases.filter((r) => r.expectedArgMatch).length;
const metrics = {
  total,
  toolCorrect: toolCorrectCount,
  toolAccuracy: Number((toolCorrectCount / total).toFixed(4)),
  predictedToolCalls: predictedToolRows.length,
  schemaValidToolCalls: schemaValidCount,
  argumentValidity: predictedToolRows.length ? Number((schemaValidCount / predictedToolRows.length).toFixed(4)) : 0,
  toolGroupCases: toolGroupCases.length,
  expectedArgMatch: argMatchCount,
  expectedArgMatchRate: toolGroupCases.length ? Number((argMatchCount / toolGroupCases.length).toFixed(4)) : 0,
  noToolCorrect: rows.filter((r) => r.group === 'no_tool' && r.toolCorrect).length,
  noToolCases: rows.filter((r) => r.group === 'no_tool').length,
};
const thresholds = dataset.thresholds;
const meetsThreshold =
  metrics.toolAccuracy >= thresholds.toolAccuracy &&
  metrics.argumentValidity >= thresholds.argumentValidity &&
  metrics.expectedArgMatchRate >= thresholds.expectedArgMatch;

const out = {
  task: 'G3 #4 — Measure tool-selection accuracy on a labelled set',
  generatedAt: new Date().toISOString(),
  model: MODEL,
  effort: EFFORT,
  dataset: 'tool-mcp/eval/tool-selection-cases.json',
  thresholds,
  metrics,
  meetsThreshold,
  attempts: attempts.length,
  usedRetry: attempts.length > 1,
  durationMs: attempts.reduce((s, a) => s + (a.durationMs || 0), 0),
  calls: attempts,
  rows,
};
fs.writeFileSync(path.join(repoRoot, 'tool-mcp', 'evidence', 'g3-tool-selection-eval.json'), JSON.stringify(out, null, 2));

const md = [];
md.push('# G3 #4 — Tool-selection accuracy on labelled set');
md.push('');
md.push(`- Model: \`${MODEL}\` · effort: \`${EFFORT}\` · dataset: \`${out.dataset}\` (${total} cases: ${toolGroupCases.length} tool + ${metrics.noToolCases} no-tool)`);
md.push(`- Thresholds: tool accuracy ≥ ${(thresholds.toolAccuracy * 100).toFixed(0)}%, argument validity ≥ ${(thresholds.argumentValidity * 100).toFixed(0)}%, expected-arg match ≥ ${(thresholds.expectedArgMatch * 100).toFixed(0)}%`);
md.push(`- Thời điểm: ${out.generatedAt}`);
md.push('');
md.push('| Metric | Result | Threshold |');
md.push('| --- | --- | --- |');
md.push(`| Tool-selection accuracy | ${(metrics.toolAccuracy * 100).toFixed(1)}% (${metrics.toolCorrect}/${total}) | ≥ ${(thresholds.toolAccuracy * 100).toFixed(0)}% |`);
md.push(`| Argument schema validity (predicted tool calls) | ${(metrics.argumentValidity * 100).toFixed(1)}% (${metrics.schemaValidToolCalls}/${metrics.predictedToolCalls}) | ≥ ${(thresholds.argumentValidity * 100).toFixed(0)}% |`);
md.push(`| Expected-argument match (tool cases) | ${(metrics.expectedArgMatchRate * 100).toFixed(1)}% (${metrics.expectedArgMatch}/${metrics.toolGroupCases}) | ≥ ${(thresholds.expectedArgMatch * 100).toFixed(0)}% |`);
md.push(`| No-tool cases correct | ${metrics.noToolCorrect}/${metrics.noToolCases} | — |`);
md.push(`| Meets threshold | ${meetsThreshold ? '✅ PASS' : '❌ FAIL'} | — |`);
md.push('');
md.push('## Per-case results');
md.push('');
md.push('| ID | Group | Expected tool | Predicted tool | Tool ✓ | Args valid | Arg subset ✓ | Arguments |');
md.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
for (const r of rows) {
  const argsShort = JSON.stringify(r.arguments).replace(/\|/g, '\\|').slice(0, 140);
  md.push(`| ${r.id} | ${r.group} | ${r.expectedTool ?? 'null'} | ${r.predictedTool ?? 'null'} | ${r.toolCorrect ? '✅' : '❌'} | ${r.schemaValid ? '✅' : '❌'} | ${r.expectedArgMatch ? '✅' : '—'} | ${argsShort} |`);
}
md.push('');
if (!meetsThreshold) {
  md.push('## Failures to inspect');
  for (const r of rows.filter((x) => !x.toolCorrect || !x.schemaValid || (x.group === 'tool' && !x.expectedArgMatch))) {
    md.push(`- **${r.id}**: prompt="${r.prompt}" expected=${r.expectedTool} ${JSON.stringify(r.expectedArgs)} → got=${r.predictedTool} ${JSON.stringify(r.arguments)} errors=${JSON.stringify(r.argErrors)}`);
  }
  md.push('');
}
fs.writeFileSync(path.join(repoRoot, 'tool-mcp', 'evidence', 'g3-tool-selection-eval.md'), md.join('\n'));

console.log('\n[tool-selection-eval] metrics:', JSON.stringify(metrics));
console.log('meetsThreshold:', meetsThreshold);
for (const r of rows.filter((x) => !x.toolCorrect || !x.schemaValid || (x.group === 'tool' && !x.expectedArgMatch))) {
  console.log(`  ATTENTION ${r.id}: expected=${r.expectedTool} ${JSON.stringify(r.expectedArgs)} got=${r.predictedTool} ${JSON.stringify(r.arguments)} errors=${JSON.stringify(r.argErrors)}`);
}
console.log('wrote tool-mcp/evidence/g3-tool-selection-eval.json + .md');
process.exit(meetsThreshold ? 0 : 1);
