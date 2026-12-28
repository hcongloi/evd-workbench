#!/usr/bin/env node
// Fixed, read-only prompt validator for the prompt-improve skill (P01–P08, P10 checks).
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const jsonMode = args.includes('--json');
const fileArg = args.find((a) => !a.startsWith('--'));
if (!fileArg) {
  console.error('Usage: node validate-prompt.mjs <prompt-file> [--json]');
  process.exit(2);
}
const cwd = process.cwd();
const file = path.resolve(cwd, fileArg);
if (file !== cwd && !file.startsWith(cwd + path.sep)) {
  console.error('Refused: prompt file must stay inside current working directory');
  process.exit(2);
}
if (!fs.existsSync(file)) {
  console.error(`File not found: ${fileArg}`);
  process.exit(2);
}
const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
const checks = [];
const add = (code, ok, label, detail = '') => checks.push({ code, ok: Boolean(ok), label, detail });

const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
add('P10', Boolean(fm && /template_id\s*:/.test(fm[1]) && /version\s*:/.test(fm[1])), 'frontmatter có template_id + version');

const idx = (tag) => {
  const m = new RegExp(`^<${tag}(?:\\s|>)`, 'm').exec(text);
  return m ? m.index : -1;
};
const dataTags = ['document', 'report', 'ticket', 'data', 'input'];
const dataTag = dataTags.find((t) => idx(t) >= 0);
const dataIdx = dataTag ? idx(dataTag) : -1;
const qIdx = idx('question');
const sysIdx = idx('system');
const outIdx = qIdx >= 0 ? qIdx : idx('instructions');

add('P01', sysIdx >= 0, 'có <system> cho chỉ dẫn tin cậy');
add('P01', Boolean(dataTag), 'tách dữ liệu bằng tag XML', dataTag ? `<${dataTag}>` : 'thiếu document/report/ticket/data/input');
add('P01', outIdx >= 0 && (qIdx >= 0 || idx('instructions') >= 0), 'có <question> hoặc <instructions> cho output contract');
add('P05', sysIdx >= 0 && dataIdx > sysIdx && (qIdx < 0 || dataIdx < qIdx), 'thứ tự stable → dữ liệu → question/output format cuối');
for (const tag of ['instructions', 'context', 'examples']) {
  const i = idx(tag);
  if (i >= 0) add('P05', dataIdx > i, `<${tag}> nằm trước dữ liệu dài (${dataTag || 'data'})`);
}

add('P06', /Người đọc|Reader|Audience/i.test(text), 'nêu người đọc kết quả');
add('P06', /Mục đích|Purpose/i.test(text), 'nêu mục đích');
add('P06', /Độ dài|Length|tối đa|\bmax\b/i.test(text), 'nêu giới hạn độ dài');
add('P06', /Khi thiếu dữ liệu|Khi thiếu|missing data|insufficient|REQ-UNKNOWN|cannot_extract|unknowns?/i.test(text), 'nêu xử lý khi thiếu dữ liệu');

const numbered = text.split(/\r?\n/).filter((l) => /^\d+\.\s/.test(l));
const withReason = numbered.filter((l) => /\(Lý do:|\(Reason:/i.test(l));
add('P06', numbered.length > 0 && withReason.length === numbered.length, 'mọi quy tắc đánh số có lý do', `${withReason.length}/${numbered.length}`);
const SHOUT = ['DỮ LIỆU', 'NGUYÊN VĂN', 'BẮT BUỘC', 'KHÔNG ĐƯỢC', 'PHẢI', 'TUYỆT ĐỐI', 'MUST', 'NEVER', 'ALWAYS', 'DO NOT'];
const shouted = SHOUT.filter((w) => text.includes(w));
add('P06', shouted.length === 0, 'không có từ hét (ALL CAPS / MUST)', shouted.length ? `thấy: ${shouted.join(', ')}` : 'sạch');

add('P07', /JSON/i.test(text) && /schema|enum|"status"/i.test(text), 'có output contract JSON + schema/enum');
add('P07', /insufficient_evidence|cannot_extract|unknowns?|REQ-UNKNOWN|"other"/i.test(text), 'có escape hatch / giá trị khi thiếu dữ liệu');
add('P08', /source_quote|evidence_quote|citation|trích nguyên văn|quote/i.test(text), 'quote-first / trích dẫn');
add('P08', /insufficient_evidence/i.test(text), 'có outcome insufficient_evidence rõ ràng');

const failures = checks.filter((c) => !c.ok);
if (jsonMode) {
  console.log(JSON.stringify({ file: path.relative(cwd, file), ok: failures.length === 0, checks }, null, 2));
} else {
  console.log(`Prompt validation: ${path.relative(cwd, file)}`);
  for (const c of checks) console.log(`  ${c.ok ? 'PASS' : 'FAIL'} [${c.code}] ${c.label}${c.detail ? ` — ${c.detail}` : ''}`);
  console.log(`RESULT: ${checks.length - failures.length}/${checks.length} pass, ${failures.length} fail`);
}
process.exit(failures.length === 0 ? 0 : 1);
