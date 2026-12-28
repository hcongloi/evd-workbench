#!/usr/bin/env node
// Before/after skill benchmark: baseline (plain rewrite) vs skill-guided (SKILL.md + template) on 4 draft prompts.
// Requires --run AND ALLOW_MODEL_CALLS=1. Deterministic rubric scoring on the outputs.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(skillDir, '..', '..', '..');
const args = process.argv.slice(2);
if (!args.includes('--run') || process.env.ALLOW_MODEL_CALLS !== '1') {
  console.error('Refused: benchmark calls the model. Re-run with --run and ALLOW_MODEL_CALLS=1.');
  process.exit(2);
}
const MODEL = process.env.EVAL_MODEL || 'deepseek/deepseek-v4.1-flash';
const EFFORT = process.env.EVAL_EFFORT || 'low';
const CMDC = process.env.CMDC_BIN || 'cmdc.cmd';
const suite = JSON.parse(fs.readFileSync(path.join(skillDir, 'tests', 'prompt-cases.json'), 'utf8'));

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
    const child = spawn(CMDC, ['-p', '--skip-onboarding', '-m', MODEL, '--effort', EFFORT], {
      cwd: root,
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

const idx = (text, tag) => {
  const m = new RegExp(`^<${tag}(?:\\s|>)`, 'm').exec(text);
  return m ? m.index : -1;
};
const SHOUT = ['DỮ LIỆU', 'NGUYÊN VĂN', 'BẮT BUỘC', 'KHÔNG ĐƯỢC', 'PHẢI', 'TUYỆT ĐỐI', 'MUST', 'NEVER', 'ALWAYS', 'DO NOT'];

function scorePrompt(prompt) {
  const text = String(prompt || '');
  const sys = idx(text, 'system');
  const dataTag = ['document', 'report', 'ticket', 'data', 'input'].find((t) => idx(text, t) >= 0);
  const data = dataTag ? idx(text, dataTag) : -1;
  const q = idx(text, 'question');
  const inst = idx(text, 'instructions');
  const out = q >= 0 ? q : inst;
  const numbered = text.split(/\r?\n/).filter((l) => /^\d+\.\s/.test(l));
  const checks = [
    { id: 'sections', ok: sys >= 0 && data >= 0 && out >= 0, label: 'có <system> + data tag + <question>/<instructions>' },
    { id: 'order', ok: sys >= 0 && data > sys && (q < 0 || data < q), label: 'thứ tự stable → dữ liệu → question/output cuối' },
    { id: 'reader_purpose', ok: /Người đọc|Reader|Audience/i.test(text) && /Mục đích|Purpose/i.test(text), label: 'nêu người đọc + mục đích' },
    { id: 'length', ok: /Độ dài|Length|tối đa|\bmax\b/i.test(text), label: 'nêu giới hạn độ dài' },
    { id: 'missing_data', ok: /Khi thiếu|missing data|thiếu thông tin|insufficient|REQ-UNKNOWN|cannot_extract/i.test(text), label: 'nêu xử lý khi thiếu dữ liệu' },
    { id: 'reasons', ok: numbered.length > 0 && numbered.every((l) => /\(Lý do:|\(Reason:/i.test(l)), label: 'mọi quy tắc đánh số có lý do' },
    { id: 'calm', ok: SHOUT.every((w) => !text.includes(w)), label: 'không ALL CAPS / MUST' },
    { id: 'contract', ok: /JSON/i.test(text) && /schema|enum/i.test(text) && /insufficient_evidence|cannot_extract|unknowns?|REQ-UNKNOWN|"other"/i.test(text), label: 'JSON schema + enum/range + escape hatch' },
    { id: 'quote', ok: /source_quote|evidence_quote|citation|trích nguyên văn/i.test(text), label: 'quote-first / trích dẫn' },
    { id: 'abstention', ok: /insufficient_evidence/i.test(text), label: 'outcome insufficient_evidence' },
    { id: 'template_meta', ok: /template_id\s*:/i.test(text) && /version\s*:/i.test(text), label: 'template frontmatter template_id + version' },
  ];
  return { checks, passed: checks.filter((c) => c.ok).length, total: checks.length };
}

function buildPrompt(mode, cases, skillGuide) {
  const caseBlock = JSON.stringify(
    cases.map((c) => ({ id: c.id, title: c.title, goal: c.goal, reader: c.reader, draft: c.draft })),
    null,
    2,
  );
  const sys =
    mode === 'baseline'
      ? 'Bạn là trợ lý viết prompt. Hãy cải thiện các prompt draft bên dưới cho tốt hơn.'
      : 'Bạn đang áp dụng skill prompt-improve. Làm theo workflow và template trong <skill_guide> dưới đây cho từng prompt draft; nếu thiếu thông tin, ghi giả định ngắn trong prompt hoặc unknown.';
  const guide = mode === 'baseline' ? '' : `<skill_guide>\n${skillGuide}\n</skill_guide>\n\n`;
  return `<system>
${sys}
</system>

${guide}<cases>
${caseBlock}
</cases>

<question>
Trả về đúng một JSON array, mỗi case một object: {"id": "CASE-AC", "improved_prompt": "toàn bộ prompt đã cải thiện"}.
Phải đủ ${cases.length} id: ${cases.map((c) => c.id).join(', ')}. Chỉ trả JSON, không markdown fence, không thêm chữ.
</question>`;
}

async function runMode(mode, cases, skillGuide) {
  const prompt = buildPrompt(mode, cases, skillGuide);
  const attempts = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const current =
      attempt === 1
        ? prompt
        : `${prompt}\n\n<validation_error>Lần trước trả sai định dạng. Hãy trả lại đúng JSON array đủ ${cases.length} id, mỗi object có id và improved_prompt là string không rỗng.</validation_error>`;
    const res = await callCli(current);
    const parsed = res.ok ? extractJson(res.text) : { ok: false, error: res.stderr || `exit ${res.code}` };
    const valid =
      parsed.ok &&
      Array.isArray(parsed.json) &&
      parsed.json.length === cases.length &&
      cases.every(
        (c, i) => parsed.json[i]?.id === c.id && typeof parsed.json[i]?.improved_prompt === 'string' && parsed.json[i].improved_prompt.trim().length > 50,
      );
    attempts.push({ attempt, ok: res.ok, code: res.code, durationMs: res.durationMs, parseOk: parsed.ok, valid, raw: res.text, stderr: res.stderr });
    if (valid) {
      const outputs = Object.fromEntries(parsed.json.map((p) => [p.id, p.improved_prompt]));
      const rows = cases.map((c) => {
        const score = scorePrompt(outputs[c.id]);
        return {
          id: c.id,
          title: c.title,
          improved_prompt_chars: outputs[c.id].length,
          passed: score.passed,
          total: score.total,
          meetsRubric: score.passed >= suite.threshold.minChecks,
          checks: score.checks,
          improved_prompt: outputs[c.id],
        };
      });
      return {
        mode,
        attempts: attempts.length,
        usedRetry: attempts.length > 1,
        durationMs: attempts.reduce((s, a) => s + (a.durationMs || 0), 0),
        calls: attempts,
        cases: rows,
        passCount: rows.filter((r) => r.meetsRubric).length,
        passRate: Number((rows.filter((r) => r.meetsRubric).length / rows.length).toFixed(4)),
        avgPassedChecks: Number((rows.reduce((s, r) => s + r.passed, 0) / rows.length).toFixed(2)),
      };
    }
  }
  return { mode, error: 'invalid model output after 2 attempts', attempts: attempts.length, calls: attempts, cases: [], passCount: 0, passRate: 0 };
}

const skillGuide = `${fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8')}\n\n${fs.readFileSync(path.join(skillDir, 'assets', 'prompt-template.md'), 'utf8')}`;
console.log(`[skill-benchmark] model=${MODEL} effort=${EFFORT} cases=${suite.cases.length}`);
const before = await runMode('baseline', suite.cases, skillGuide);
const after = await runMode('skill-guided', suite.cases, skillGuide);

const out = {
  task: 'S03/S06 — skill benchmark before vs after',
  generatedAt: new Date().toISOString(),
  model: MODEL,
  effort: EFFORT,
  dataset: 'tests/prompt-cases.json',
  rubric: { ...suite.threshold, checks: '11 deterministic checks per improved prompt' },
  before,
  after,
  delta: {
    passRate: Number((after.passRate - before.passRate).toFixed(4)),
    avgPassedChecks: Number((after.avgPassedChecks - before.avgPassedChecks).toFixed(2)),
  },
  improved: after.passRate >= suite.threshold.passRateTarget && after.passRate > before.passRate && after.avgPassedChecks > before.avgPassedChecks,
};
const evidenceDir = path.join(root, 'docs', 'skill-evidence');
fs.mkdirSync(evidenceDir, { recursive: true });
fs.writeFileSync(path.join(evidenceDir, 'skill-benchmark.json'), JSON.stringify(out, null, 2));

const md = [];
md.push('# S03 — Skill benchmark: baseline (chưa có skill) vs skill-guided');
md.push('');
md.push(`- Model: \`${MODEL}\` · effort: \`${EFFORT}\` · bộ ca: \`${out.dataset}\` (${suite.cases.length} draft prompt)`);
md.push(`- Rubric: ${out.rubric.checks}; đạt nếu ≥ ${suite.threshold.minChecks}/${suite.threshold.maxChecks} check; pass-rate mục tiêu ≥ ${(suite.threshold.passRateTarget * 100).toFixed(0)}%`);
md.push(`- Thời điểm: ${out.generatedAt}`);
md.push('');
md.push('| Chế độ | Pass rate | Điểm TB / 11 | Retry | Thời gian |');
md.push('| --- | --- | --- | --- | --- |');
for (const r of [before, after]) {
  md.push(
    `| ${r.mode} | ${r.error ? 'ERROR ' + r.error : `${(r.passRate * 100).toFixed(0)}% (${r.passCount}/${r.cases.length})`} | ${r.avgPassedChecks ?? '—'} | ${r.usedRetry ? 'có' : 'không'} | ${r.durationMs ?? 0} ms |`,
  );
}
md.push('');
if (out.delta) md.push(`**Chênh lệch skill-guided − baseline: pass rate +${(out.delta.passRate * 100).toFixed(0)} điểm %, điểm TB +${out.delta.avgPassedChecks} check.**`);
md.push('');
md.push('## Theo từng case');
md.push('');
md.push('| Case | Baseline đạt | Skill-guided đạt | Checks trước | Checks sau |');
md.push('| --- | --- | --- | --- | --- |');
for (const c of suite.cases) {
  const b = before.cases.find((x) => x.id === c.id);
  const a = after.cases.find((x) => x.id === c.id);
  md.push(
    `| ${c.id} — ${c.title} | ${b ? (b.meetsRubric ? '✅' : '❌') : '—'} (${b?.passed ?? 0}/11) | ${a ? (a.meetsRubric ? '✅' : '❌') : '—'} (${a?.passed ?? 0}/11) | ${b?.checks?.filter((x) => !x.ok).map((x) => x.id).join(', ') || '—'} | ${a?.checks?.filter((x) => !x.ok).map((x) => x.id).join(', ') || '—'} |`,
  );
}
md.push('');
md.push('## Chi tiết check (tỉ lệ đạt trên 4 case)');
md.push('');
md.push('| Check | Baseline | Skill-guided |');
md.push('| --- | --- | --- |');
const checkIds = before.cases[0]?.checks?.map((c) => c.id) || after.cases[0]?.checks?.map((c) => c.id) || [];
for (const id of checkIds) {
  const label = before.cases[0]?.checks?.find((c) => c.id === id)?.label || after.cases[0]?.checks?.find((c) => c.id === id)?.label || id;
  const bCount = before.cases.filter((c) => c.checks.find((x) => x.id === id)?.ok).length;
  const aCount = after.cases.filter((c) => c.checks.find((x) => x.id === id)?.ok).length;
  md.push(`| ${label} | ${bCount}/${suite.cases.length} | ${aCount}/${suite.cases.length} |`);
}
md.push('');
fs.writeFileSync(path.join(evidenceDir, 'skill-benchmark.md'), md.join('\n'));

console.log('\n[skill-benchmark] results:');
for (const r of [before, after]) {
  console.log(`  ${r.mode}: ${r.error ? 'ERROR ' + r.error : `passRate=${(r.passRate * 100).toFixed(0)}% (${r.passCount}/${r.cases.length}) avgChecks=${r.avgPassedChecks}/11 retries=${r.usedRetry}`}`);
}
console.log('[skill-benchmark] wrote docs/skill-evidence/skill-benchmark.json + skill-benchmark.md');
process.exit(out.improved ? 0 : 1);
