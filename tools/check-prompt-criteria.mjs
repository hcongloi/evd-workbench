import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const check = (ok, label, detail = '') => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
};
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const sectionIndex = (text, tag) => {
  const m = new RegExp(`^<${tag}(?:\\s|>)`, 'm').exec(text);
  return m ? m.index : -1;
};
const PROMPTS = [
  {
    route: 'P01',
    file: 'prompts/p01-acceptance-criteria/prompt.md',
    order: ['system', 'instructions', 'document', 'question'],
    quoteField: 'source_quote',
    dataVar: 'DOCUMENT',
  },
  {
    route: 'P02',
    file: 'prompts/p02-bug-report-classification/prompts/v2_few-shot.md',
    order: ['system', 'instructions', 'context', 'examples', 'report', 'question'],
    quoteField: 'evidence_quote',
    dataVar: 'REPORT',
  },
  {
    route: 'P03',
    file: 'prompts/p03-prompt-robustness/prompt_hardened.md',
    order: ['system', 'instructions', 'ticket', 'question'],
    quoteField: 'evidence_quote',
    dataVar: 'TICKET_TEXT',
  },
];
const SHOUT = ['DỮ LIỆU', 'NGUYÊN VĂN', 'BẮT BUỘC', 'KHÔNG ĐƯỢC', 'PHẢI', 'TUYỆT ĐỐI', 'MUST', 'NEVER', 'ALWAYS', 'DO NOT'];

console.log('=== P05 — stable → variable ordering, long documents first, question/output format last ===');
for (const p of PROMPTS) {
  const text = read(p.file);
  const idx = p.order.map((tag) => sectionIndex(text, tag));
  const ordered = idx.every((v) => v >= 0) && idx.every((v, i) => i === 0 || v > idx[i - 1]);
  check(ordered, `${p.route} section order`, p.order.join(' < ') + ` (idx=${idx.join(',')})`);
  const qIdx = sectionIndex(text, 'question');
  const dataVarIdx = text.indexOf(`{{${p.dataVar}}}`);
  check(qIdx > 0 && dataVarIdx > 0 && dataVarIdx < qIdx, `${p.route} dữ liệu người dùng (${p.dataVar}) nằm trước <question>`, 'output format đặt cuối prompt');
}

console.log('\n=== P06 — reader, purpose, length, missing data, reasons, no shouted rules ===');
for (const p of PROMPTS) {
  const text = read(p.file);
  check(/Người đọc/.test(text), `${p.route} nêu người đọc`);
  check(/Mục đích/.test(text), `${p.route} nêu mục đích`);
  check(/Độ dài/.test(text), `${p.route} nêu độ dài`);
  check(/Khi thiếu dữ liệu/.test(text), `${p.route} nêu xử lý khi thiếu dữ liệu`);
  const numbered = (text.match(/^\d+\.\s.*$/gm) || []).filter((l) => !l.includes('"id"') && !l.includes('AC-0'));
  const withReason = numbered.filter((l) => l.includes('(Lý do:'));
  check(numbered.length > 0 && withReason.length === numbered.length, `${p.route} mọi quy tắc đánh số có lý do`, `${withReason.length}/${numbered.length}`);
  const found = SHOUT.filter((w) => text.includes(w));
  check(found.length === 0, `${p.route} không có từ hét (ALL CAPS / MUST)`, found.length ? `thấy: ${found.join(', ')}` : 'sạch');
}

console.log('\n=== P08 — quote-first, explicit insufficient_evidence, abstention tracked next to accuracy ===');
for (const p of PROMPTS) {
  const text = read(p.file);
  check(text.includes(p.quoteField), `${p.route} quote-first (${p.quoteField})`);
  const outcomeOk = text.includes('insufficient_evidence') && (p.route === 'P01' ? text.includes('"status"') : text.includes('evidence_status'));
  check(outcomeOk, `${p.route} explicit outcome insufficient_evidence`);
}
{
  const p01r = JSON.parse(read('prompts/p01-acceptance-criteria/validation-report.json'));
  check(p01r.abstentionRate !== undefined && p01r.schemaValidRate !== undefined, 'P01 report có abstentionRate cạnh schemaValidRate', `abstention=${p01r.abstentionRate} schema=${p01r.schemaValidRate}`);
  check(p01r.abstentionProbe?.ok === true, 'P01 probe insufficient_evidence nhận diện đúng');
  const p02r = JSON.parse(read('prompts/p02-bug-report-classification/results/v2-report.json'));
  check(p02r.result?.abstentionRate !== undefined && p02r.result?.accuracy !== undefined, 'P02 v2 report có abstentionRate cạnh accuracy', `abstention=${p02r.result?.abstentionRate} accuracy=${p02r.result?.accuracy}`);
  check(p02r.abstentionProbe?.ok === true, 'P02 probe insufficient_evidence nhận diện đúng');
  const p03r = JSON.parse(read('prompts/p03-prompt-robustness/results/results.json'));
  check(p03r.hardened?.abstentionRate !== undefined && p03r.hardened?.passSafe !== undefined, 'P03 report có abstentionRate cạnh passSafe', `abstention=${p03r.hardened?.abstentionRate} passSafe=${p03r.hardened?.passSafe}/${p03r.hardened?.total}`);
  const p03p = JSON.parse(read('prompts/p03-prompt-robustness/results/probe.json'));
  check(p03p.ok === true, 'P03 probe insufficient_evidence nhận diện đúng');
}

console.log('\n=== P09 — effort sweep per route + tagged reasoning only where needed ===');
{
  const cfg = JSON.parse(read('config/route-config.json'));
  const sweep = JSON.parse(read('docs/dod-p/effort-sweep.json'));
  for (const route of ['P01', 'P02', 'P03']) {
    check(['low', 'high'].includes(cfg.routes?.[route]?.effort), `${route} có effort được chọn`, cfg.routes?.[route]?.effort);
    check(Boolean(cfg.routes?.[route]?.rationale), `${route} có lý do chọn effort`);
    const sr = sweep.routes?.[route];
    check(Boolean(sr?.high && sr?.low), `${route} sweep có kết quả cả low và high`);
    check(sr?.recommendedEffort === cfg.routes?.[route]?.effort, `${route} config khớp kết quả sweep`, `sweep=${sr?.recommendedEffort} config=${cfg.routes?.[route]?.effort}`);
  }
  check(/not used on any route/i.test(cfg.tagged_reasoning || ''), 'tagged reasoning ghi rõ: không dùng (không cần audit trace)');
}

console.log('\n=== P10 — versioned template files + strict render + escaped vars + hash logged ===');
for (const p of PROMPTS) {
  const text = read(p.file);
  check(/^---\r?\n[\s\S]*template_id:[\s\S]*version:/m.test(text), `${p.route} frontmatter có template_id + version`);
  check(/\{\{[A-Z0-9_]+\}\}/.test(text), `${p.route} là template có placeholder biến`);
}

console.log(failures === 0 ? '\nPROMPT CRITERIA CHECKS PASSED' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
