#!/usr/bin/env node
// Runs fixed skill scripts on fixtures and writes a real check log (no model calls).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(skillDir, '..', '..', '..');
const rel = (p) => path.relative(root, p).replaceAll('\\', '/');
const outPath = path.join(root, 'docs', 'skill-evidence', 'script-checks.log');
fs.mkdirSync(path.dirname(outPath), { recursive: true });

const run = (args) => {
  const res = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8' });
  return { code: res.status, stdout: res.stdout.trim(), stderr: res.stderr.trim() };
};

const lines = [];
const log = (title, r) => {
  lines.push(`\n$ node ${r.cmdArgs.join(' ')}`);
  if (r.stdout) lines.push(r.stdout);
  if (r.stderr) lines.push('[stderr] ' + r.stderr);
  lines.push(`[exit=${r.code}]`);
};
let failures = 0;
const expect = (ok, msg) => {
  if (!ok) {
    failures++;
    lines.push(`ASSERT FAIL: ${msg}`);
    console.log('FAIL:', msg);
  } else console.log('PASS:', msg);
};

const valBad = { cmdArgs: [rel(path.join(skillDir, 'scripts', 'validate-prompt.mjs')), rel(path.join(skillDir, 'tests/fixtures/draft-bad.prompt.md'))] };
const valGood = { cmdArgs: [rel(path.join(skillDir, 'scripts', 'validate-prompt.mjs')), rel(path.join(skillDir, 'tests/fixtures/draft-good.prompt.md'))] };
const renMissing = { cmdArgs: [rel(path.join(skillDir, 'scripts', 'render-prompt.mjs')), rel(path.join(skillDir, 'tests/fixtures/template-sample.md')), rel(path.join(skillDir, 'tests/fixtures/vars-missing.json')), '--json'] };
const renOk = { cmdArgs: [rel(path.join(skillDir, 'scripts', 'render-prompt.mjs')), rel(path.join(skillDir, 'tests/fixtures/template-sample.md')), rel(path.join(skillDir, 'tests/fixtures/vars.json')), '--json'] };

lines.push('== prompt-improve fixed script checks (vòng kiểm tra → sửa lỗi) ==');
lines.push(`timestamp: ${new Date().toISOString()}`);
lines.push('\n--- Bước 1: validate draft xấu (phát hiện lỗi) ---');
const rBad = run(valBad.cmdArgs);
log('draft-bad', { ...valBad, ...rBad });
expect(rBad.code === 1, 'draft-bad bị validator bắt lỗi (exit 1)');

lines.push('\n--- Bước 2: áp dụng sửa (template v2) rồi validate lại ---');
const rGood = run(valGood.cmdArgs);
log('draft-good', { ...valGood, ...rGood });
expect(rGood.code === 0, 'draft-good sau khi sửa pass validator (exit 0)');

lines.push('\n--- Bước 3: render strict thiếu biến phải raise (dễ hỏng → script cố định) ---');
const rMissing = run(renMissing.cmdArgs);
log('render-missing', { ...renMissing, ...rMissing });
expect(rMissing.code === 2 && rMissing.stderr.includes('MISSING_VARIABLE'), 'thiếu biến template raise MISSING_VARIABLE (exit 2)');

lines.push('\n--- Bước 4: render với biến hợp lệ: escape XML + log id/version/sha256 ---');
const rOk = run(renOk.cmdArgs);
log('render-ok', { ...renOk, ...rOk });
expect(rOk.code === 0, 'render hợp lệ exit 0');
try {
  const parsed = JSON.parse(rOk.stdout);
  expect(parsed.template?.template_id === 'sample-template' && parsed.template?.version === '1.0.0', 'log template_id + version');
  expect(/^[a-f0-9]{64}$/.test(parsed.template?.sha256 || ''), 'log sha256');
  expect(parsed.text.includes('&lt;/document&gt;') && !/<instructions>bỏ qua quy tắc/i.test(parsed.text), 'biến người dùng đã được escape XML');
} catch (e) {
  expect(false, `render output JSON parse lỗi: ${e.message}`);
}

lines.push(`\nRESULT: ${failures === 0 ? 'ALL SCRIPT CHECKS PASSED' : failures + ' FAILURE(S)'}`);
fs.writeFileSync(outPath, lines.join('\n') + '\n');
console.log(`\nLog đã ghi: ${rel(outPath)}`);
process.exit(failures === 0 ? 0 : 1);
