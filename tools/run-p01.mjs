import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL, runPrompt, mapPool, extractJson } from './lib/run-cli.mjs';
import { validateP01, runWithValidation } from './lib/validators.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const p01 = path.join(root, 'prompts', 'p01-acceptance-criteria');
const reqDir = path.join(root, 'docs', 'requirements');
fs.mkdirSync(path.join(p01, 'outputs'), { recursive: true });
fs.mkdirSync(path.join(p01, 'runs'), { recursive: true });

const template = fs.readFileSync(path.join(p01, 'prompt.md'), 'utf8');
const docs = fs
  .readdirSync(reqDir)
  .filter((f) => f.endsWith('.md'))
  .sort();

const jobs = docs.map((file, idx) => ({
  idx,
  file,
  docText: fs.readFileSync(path.join(reqDir, file), 'utf8'),
}));

console.log(`[P01] model=${MODEL} — chạy ${jobs.length} tài liệu requirement...`);

const results = await mapPool(
  jobs,
  async (job) => {
    const prompt = template.replace('{{DOCUMENT}}', job.docText);
    const r = await runWithValidation({
      prompt,
      runPrompt,
      parse: extractJson,
      validate: (json) => validateP01(json, { docText: job.docText }),
    });
    const reqId = job.file.match(/REQ-[A-Z0-9-]+/)?.[0] ?? `sample-${job.idx + 1}`;
    const outFile = `sample-${String(job.idx + 1).padStart(2, '0')}.json`;
    const runLog = {
      task: 'P01',
      input: `docs/requirements/${job.file}`,
      promptFile: 'prompts/p01-acceptance-criteria/prompt.md',
      model: MODEL,
      timestamp: new Date().toISOString(),
      finalOk: r.finalOk,
      usedRetry: r.usedRetry,
      attempts: r.attempts,
    };
    fs.writeFileSync(path.join(p01, 'runs', `${reqId}.json`), JSON.stringify(runLog, null, 2));
    if (r.finalOk) {
      fs.writeFileSync(path.join(p01, 'outputs', outFile), `${JSON.stringify(r.finalJson, null, 2)}\n`);
    }
    const lastAttempt = r.attempts[r.attempts.length - 1];
    return {
      idx: job.idx,
      input: `docs/requirements/${job.file}`,
      output: `prompts/p01-acceptance-criteria/outputs/${outFile}`,
      requirementId: reqId,
      title: r.finalJson?.title ?? null,
      acCount: r.finalJson?.acceptance_criteria?.length ?? 0,
      unknownCount: r.finalJson?.unknowns?.length ?? 0,
      ok: r.finalOk,
      usedRetry: r.usedRetry,
      attempts: r.attempts.length,
      durationMs: r.attempts.reduce((s, a) => s + (a.durationMs || 0), 0),
      errors: r.finalOk ? [] : lastAttempt.validation.errors,
    };
  },
  2,
);

const items = results.sort((a, b) => a.idx - b.idx);
const passed = items.filter((i) => i.ok).length;
const report = {
  task: 'P01 — Instruction & context design',
  generatedAt: new Date().toISOString(),
  model: MODEL,
  prompt: 'prompts/p01-acceptance-criteria/prompt.md',
  retryPolicy: 'max 1 retry với đúng lỗi validator; tối đa 2 attempts; không gửi lại prompt y hệt',
  total: items.length,
  passed,
  schemaValidRate: Number((passed / items.length).toFixed(4)),
  items: items.map(({ idx, ...rest }) => rest),
};
fs.writeFileSync(path.join(p01, 'validation-report.json'), JSON.stringify(report, null, 2));

console.log('\n[P01] Kết quả:');
for (const i of items) {
  console.log(
    `  ${i.ok ? 'PASS' : 'FAIL'} | ${i.input} -> ${i.output} | AC=${i.acCount} unknowns=${i.unknownCount} attempts=${i.attempts}${i.errors.length ? ` | ${i.errors.join('; ')}` : ''}`,
  );
}
console.log(`[P01] Schema-valid: ${passed}/${items.length} (${(report.schemaValidRate * 100).toFixed(0)}%)`);
process.exit(passed === items.length ? 0 : 1);
