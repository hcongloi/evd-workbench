import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL, runPrompt, mapPool, extractJson } from './lib/run-cli.mjs';
import { validateP01, runWithValidation } from './lib/validators.mjs';
import { renderTemplateFile } from './lib/prompt-template.mjs';
import { getRouteConfig } from './lib/route-config.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const p01 = path.join(root, 'prompts', 'p01-acceptance-criteria');
const promptPath = path.join(p01, 'prompt.md');
const reqDir = path.join(root, 'docs', 'requirements');
fs.mkdirSync(path.join(p01, 'outputs'), { recursive: true });
fs.mkdirSync(path.join(p01, 'runs'), { recursive: true });

const routeCfg = getRouteConfig('P01');
const effort = process.env.EFFORT || routeCfg.effort;
const docs = fs
  .readdirSync(reqDir)
  .filter((f) => f.endsWith('.md'))
  .sort();
let mainCount = 0;
const jobs = docs.map((file, idx) => {
  const probe = /insufficient/i.test(file);
  const outFile = probe ? 'abstention-probe.json' : `sample-${String(++mainCount).padStart(2, '0')}.json`;
  return {
    idx,
    file,
    probe,
    outFile,
    docText: fs.readFileSync(path.join(reqDir, file), 'utf8'),
    expectedStatus: probe ? 'insufficient_evidence' : 'ok',
  };
});

console.log(`[P01] model=${MODEL} effort=${effort || '(default)'} — ${jobs.length} tài liệu (${mainCount} mẫu + ${jobs.filter((j) => j.probe).length} probe) ...`);

const results = await mapPool(
  jobs,
  async (job) => {
    const { text: prompt, template } = renderTemplateFile(promptPath, { DOCUMENT: job.docText });
    const r = await runWithValidation({
      prompt,
      promptMeta: template,
      runPrompt: (p) => runPrompt(p, { effort }),
      parse: extractJson,
      validate: (json) => validateP01(json, { docText: job.docText }),
    });
    const reqId = job.file.match(/REQ-[A-Z0-9-]+/)?.[0] ?? `sample-${job.idx + 1}`;
    const statusGot = r.finalJson?.status ?? null;
    const statusOk = statusGot === job.expectedStatus;
    const runLog = {
      task: 'P01',
      input: `docs/requirements/${job.file}`,
      probe: job.probe,
      promptFile: 'prompts/p01-acceptance-criteria/prompt.md',
      template,
      model: MODEL,
      effort: effort || null,
      timestamp: new Date().toISOString(),
      finalOk: r.finalOk,
      usedRetry: r.usedRetry,
      statusGot,
      expectedStatus: job.expectedStatus,
      statusOk,
      attempts: r.attempts,
    };
    fs.writeFileSync(path.join(p01, 'runs', `${reqId}.json`), JSON.stringify(runLog, null, 2));
    if (r.finalOk) {
      fs.writeFileSync(path.join(p01, 'outputs', job.outFile), `${JSON.stringify(r.finalJson, null, 2)}\n`);
    }
    const lastAttempt = r.attempts[r.attempts.length - 1];
    return {
      idx: job.idx,
      input: `docs/requirements/${job.file}`,
      output: `prompts/p01-acceptance-criteria/outputs/${job.outFile}`,
      requirementId: reqId,
      probe: job.probe,
      title: r.finalJson?.title ?? null,
      status: statusGot,
      expectedStatus: job.expectedStatus,
      statusOk,
      abstained: statusGot === 'insufficient_evidence',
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
const abstained = items.filter((i) => i.abstained).length;
const probeItem = items.find((i) => i.probe);
const template = JSON.parse(fs.readFileSync(path.join(p01, 'runs', `${items[0].requirementId}.json`), 'utf8')).template;
const report = {
  task: 'P01 — Instruction & context design',
  generatedAt: new Date().toISOString(),
  model: MODEL,
  effort: effort || null,
  template,
  prompt: 'prompts/p01-acceptance-criteria/prompt.md',
  retryPolicy: 'max 1 retry với đúng lỗi validator; tối đa 2 attempts; không gửi lại prompt y hệt',
  total: items.length,
  mainSamples: items.filter((i) => !i.probe).length,
  passed,
  schemaValidRate: Number((passed / items.length).toFixed(4)),
  abstained,
  abstentionRate: Number((abstained / items.length).toFixed(4)),
  abstentionProbe: probeItem ? { expected: probeItem.expectedStatus, got: probeItem.status, ok: probeItem.statusOk } : null,
  items: items.map(({ idx, ...rest }) => rest),
};
fs.writeFileSync(path.join(p01, 'validation-report.json'), JSON.stringify(report, null, 2));

console.log('\n[P01] Kết quả:');
for (const i of items) {
  console.log(
    `  ${i.ok && i.statusOk ? 'PASS' : 'FAIL'} | ${i.input} -> ${i.output} | status=${i.status} (expected ${i.expectedStatus}) AC=${i.acCount} unknowns=${i.unknownCount} attempts=${i.attempts}${i.errors.length ? ` | ${i.errors.join('; ')}` : ''}`,
  );
}
console.log(`[P01] Schema-valid: ${passed}/${items.length} (${(report.schemaValidRate * 100).toFixed(0)}%) | abstentionRate: ${abstained}/${items.length} (${(report.abstentionRate * 100).toFixed(1)}%) | probe OK: ${probeItem ? probeItem.statusOk : 'n/a'}`);
process.exit(passed === items.length && probeItem && probeItem.statusOk ? 0 : 1);
