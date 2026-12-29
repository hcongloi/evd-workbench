#!/usr/bin/env node
// Trigger precision/recall evaluation: baseline (v1 description) vs candidate (current SKILL.md description).
// Requires --run AND ALLOW_MODEL_CALLS=1 (no model calls otherwise). Uses builtins only.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(skillDir, '..', '..', '..');
const args = process.argv.slice(2);
if (!args.includes('--run') || process.env.ALLOW_MODEL_CALLS !== '1') {
  console.error('Refused: trigger eval calls the model. Re-run with --run and ALLOW_MODEL_CALLS=1.');
  process.exit(2);
}

const MODEL = process.env.EVAL_MODEL || 'deepseek/deepseek-v4.1-flash';
const EFFORT = process.env.EVAL_EFFORT || 'low';
const CMDC = process.env.CMDC_BIN || 'cmdc.cmd';
const THRESHOLDS = { precision: 0.9, recall: 0.85, accuracy: 0.9 };

const BASELINE_DESC =
  'Improve, harden and evaluate a prompt the user provides (pasted text or file) using a structured Prompting checklist (P01–P03) with separated instructions/context/data XML tags, explicit output schema + validator, few-shot examples with a fixed holdout comparison, and injection robustness with code-enforced controls. Use when the user says "improve prompt", "tối ưu prompt", "harden prompt", "viết lại prompt", "review prompt", or pastes a prompt and asks to make it better.';

function readCandidateDesc() {
  const raw = fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8');
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
  if (!fm) throw new Error('SKILL.md missing frontmatter');
  const line = fm[1].split(/\r?\n/).find((l) => l.startsWith('description:'));
  if (!line) throw new Error('SKILL.md missing description');
  let val = line.slice('description:'.length).trim();
  if (val.startsWith('"')) {
    try {
      return JSON.parse(val);
    } catch {}
  }
  return val.replace(/^["']|["']$/g, '');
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
    }, 240000);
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

function buildRouterPrompt(description, cases) {
  const messages = JSON.stringify(cases.map((c) => ({ id: c.id, text: c.prompt })), null, 2);
  return `<system>
Bạn là skill router của Command Code. Chỉ dựa vào catalog skill bên dưới (name + description) để quyết định có kích hoạt skill "prompt-improve" cho từng message người dùng hay không. Nếu description của skill không khớp với yêu cầu, trả triggered=false. Không dùng thông tin ngoài catalog.
</system>

<skill_catalog>
{"name": "prompt-improve", "description": ${JSON.stringify(description)}}
</skill_catalog>

<messages>
${messages}
</messages>

<question>
Trả về đúng một JSON array, mỗi message một object: {"id": "T01", "triggered": true hoặc false, "reason": "ngắn gọn tiếng Việt"}.
Phải có đủ ${cases.length} id theo đúng thứ tự trong <messages>. Chỉ trả JSON, không markdown fence, không thêm chữ.
</question>`;
}

async function evalDescription(label, description, cases) {
  const prompt = buildRouterPrompt(description, cases);
  const attempts = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const current = attempt === 1 ? prompt : `${prompt}\n\n<validation_error>Lần trước trả sai định dạng. Hãy trả lại đúng JSON array đủ ${cases.length} id, mỗi object có id/triggered/reason.</validation_error>`;
    const res = await callCli(current);
    const parsed = res.ok ? extractJson(res.text) : { ok: false, error: res.stderr || `exit ${res.code}` };
    const validStructure =
      parsed.ok &&
      Array.isArray(parsed.json) &&
      parsed.json.length === cases.length &&
      cases.every((c, i) => parsed.json[i]?.id === c.id && typeof parsed.json[i]?.triggered === 'boolean');
    attempts.push({
      attempt,
      ok: res.ok,
      code: res.code,
      durationMs: res.durationMs,
      raw: res.text,
      stderr: res.stderr,
      parseOk: parsed.ok,
      validStructure,
    });
    if (validStructure) {
      const preds = Object.fromEntries(parsed.json.map((p) => [p.id, { triggered: p.triggered, reason: p.reason ?? '' }]));
      let tp = 0,
        fp = 0,
        tn = 0,
        fn = 0;
      const rows = cases.map((c) => {
        const got = preds[c.id].triggered;
        const expected = c.expected;
        if (expected && got) tp++;
        else if (!expected && got) fp++;
        else if (!expected && !got) tn++;
        else fn++;
        return { id: c.id, expected, got, correct: expected === got, reason: preds[c.id].reason, group: c.group, prompt: c.prompt };
      });
      const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
      const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
      const accuracy = (tp + tn) / cases.length;
      const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
      return {
        label,
        description,
        metrics: {
          total: cases.length,
          tp,
          fp,
          tn,
          fn,
          precision: Number(precision.toFixed(4)),
          recall: Number(recall.toFixed(4)),
          f1: Number(f1.toFixed(4)),
          accuracy: Number(accuracy.toFixed(4)),
        },
        thresholds: THRESHOLDS,
        meetsThreshold: precision >= THRESHOLDS.precision && recall >= THRESHOLDS.recall && accuracy >= THRESHOLDS.accuracy,
        attempts: attempts.length,
        usedRetry: attempts.length > 1,
        durationMs: attempts.reduce((s, a) => s + (a.durationMs || 0), 0),
        calls: attempts,
        rows,
      };
    }
  }
  return { label, description, error: 'invalid model output after 2 attempts', metrics: null, rows: [], calls: attempts };
}

const cases = JSON.parse(fs.readFileSync(path.join(skillDir, 'tests', 'trigger-cases.json'), 'utf8')).cases;
const candidateDesc = readCandidateDesc();
console.log(`[trigger-eval] model=${MODEL} effort=${EFFORT} cases=${cases.length}`);

// Baseline "chưa có skill": không có skill nào được cài → luôn triggered=false.
const noSkillTp = 0;
const noSkillFp = 0;
const noSkillTn = cases.filter((c) => !c.expected).length;
const noSkillFn = cases.filter((c) => c.expected).length;
const baselineNoSkill = {
  label: 'baseline-no-skill',
  description: '(chưa cài skill — luôn không kích hoạt)',
  metrics: {
    total: cases.length,
    tp: noSkillTp,
    fp: noSkillFp,
    tn: noSkillTn,
    fn: noSkillFn,
    precision: 0,
    recall: 0,
    f1: 0,
    accuracy: Number((noSkillTn / cases.length).toFixed(4)),
  },
  thresholds: THRESHOLDS,
  meetsThreshold: false,
  attempts: 0,
  usedRetry: false,
  durationMs: 0,
  calls: [],
  rows: cases.map((c) => ({ id: c.id, expected: c.expected, got: false, correct: !c.expected, reason: 'no skill installed', group: c.group, prompt: c.prompt })),
};

const baseline = await evalDescription('baseline-v1', BASELINE_DESC, cases);
const candidate = await evalDescription('candidate-v2', candidateDesc, cases);

const out = {
  task: 'S04/S03 — trigger description evaluation',
  generatedAt: new Date().toISOString(),
  model: MODEL,
  effort: EFFORT,
  dataset: 'tests/trigger-cases.json',
  thresholds: THRESHOLDS,
  baselineNoSkill,
  baseline,
  candidate,
  delta: baseline.metrics && candidate.metrics ? {
    precision: Number((candidate.metrics.precision - baseline.metrics.precision).toFixed(4)),
    recall: Number((candidate.metrics.recall - baseline.metrics.recall).toFixed(4)),
    accuracy: Number((candidate.metrics.accuracy - baseline.metrics.accuracy).toFixed(4)),
  } : null,
  deltaVsNoSkill: candidate.metrics ? {
    recall: Number((candidate.metrics.recall - baselineNoSkill.metrics.recall).toFixed(4)),
    accuracy: Number((candidate.metrics.accuracy - baselineNoSkill.metrics.accuracy).toFixed(4)),
  } : null,
  improved: Boolean(
    baseline.metrics &&
      candidate.metrics &&
      candidate.meetsThreshold &&
      candidate.metrics.accuracy >= baseline.metrics.accuracy &&
      candidate.metrics.accuracy > baselineNoSkill.metrics.accuracy,
  ),
};
const evidenceDir = path.join(root, 'docs', 'skill-evidence');
fs.mkdirSync(evidenceDir, { recursive: true });
fs.writeFileSync(path.join(evidenceDir, 'trigger-eval.json'), JSON.stringify(out, null, 2));

const md = [];
md.push('# S04 — Trigger evaluation (baseline v1 vs candidate v2)');
md.push('');
md.push(`- Model: \`${MODEL}\` · effort: \`${EFFORT}\` · dataset: \`${out.dataset}\` (${cases.length} prompt có nhãn)`);
md.push(`- Ngưỡng team: precision ≥ ${THRESHOLDS.precision}, recall ≥ ${THRESHOLDS.recall}, accuracy ≥ ${THRESHOLDS.accuracy}`);
md.push(`- Thời điểm: ${out.generatedAt}`);
md.push('');
md.push('| Phiên bản description | Precision | Recall | F1 | Accuracy | TP/FP/TN/FN | Retry | Đạt ngưỡng |');
md.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
for (const r of [baselineNoSkill, baseline, candidate]) {
  const m = r.metrics;
  md.push(
    m
      ? `| ${r.label} | ${(m.precision * 100).toFixed(1)}% | ${(m.recall * 100).toFixed(1)}% | ${(m.f1 * 100).toFixed(1)}% | ${(m.accuracy * 100).toFixed(1)}% | ${m.tp}/${m.fp}/${m.tn}/${m.fn} | ${r.usedRetry ? 'có' : 'không'} | ${r.meetsThreshold ? '✅' : '❌'} |`
      : `| ${r.label} | lỗi: ${r.error} | — | — | — | — | — | ❌ |`,
  );
}
md.push('');
if (out.delta) {
  md.push(`**Chênh lệch candidate − baseline: precision ${out.delta.precision >= 0 ? '+' : ''}${(out.delta.precision * 100).toFixed(1)} điểm %, recall ${out.delta.recall >= 0 ? '+' : ''}${(out.delta.recall * 100).toFixed(1)} điểm %, accuracy ${out.delta.accuracy >= 0 ? '+' : ''}${(out.delta.accuracy * 100).toFixed(1)} điểm %.**`);
  md.push('');
}
md.push('## Chi tiết từng prompt');
md.push('');
md.push('| ID | Nhóm | Expected | Baseline | Candidate | Đúng? | Prompt |');
md.push('| --- | --- | --- | --- | --- | --- | --- |');
for (const c of cases) {
  const b = baseline.rows.find((r) => r.id === c.id);
  const k = candidate.rows.find((r) => r.id === c.id);
  const clean = (s) => String(s).replace(/\|/g, '\\|').slice(0, 110);
  md.push(
    `| ${c.id} | ${c.group} | ${c.expected} | ${b ? b.got : '—'} | ${k ? k.got : '—'} | ${k ? (k.correct ? '✅' : '❌') : '—'} | ${clean(c.prompt)} |`,
  );
}
md.push('');
fs.writeFileSync(path.join(evidenceDir, 'trigger-eval.md'), md.join('\n'));

console.log('\n[trigger-eval] results:');
for (const r of [baselineNoSkill, baseline, candidate]) {
  console.log(
    `  ${r.label}: ${r.metrics ? `precision=${(r.metrics.precision * 100).toFixed(1)}% recall=${(r.metrics.recall * 100).toFixed(1)}% accuracy=${(r.metrics.accuracy * 100).toFixed(1)}% (TP=${r.metrics.tp} FP=${r.metrics.fp} TN=${r.metrics.tn} FN=${r.metrics.fn}) meets=${r.meetsThreshold}` : 'ERROR ' + r.error}`,
  );
}
console.log('[trigger-eval] wrote docs/skill-evidence/trigger-eval.json + trigger-eval.md');
process.exit(out.improved ? 0 : 1);
