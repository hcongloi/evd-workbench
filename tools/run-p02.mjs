import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL, runPrompt, mapPool, extractJson } from './lib/run-cli.mjs';
import { validateP02, runWithValidation } from './lib/validators.mjs';
import { renderTemplateFile } from './lib/prompt-template.mjs';
import { getRouteConfig } from './lib/route-config.mjs';
import { buildP02V2Report } from './lib/p02-v2-report.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'prompts', 'p02-bug-report-classification');
const outDir = path.join(dir, 'outputs');
const runsDir = path.join(dir, 'runs');
const resultsDir = path.join(dir, 'results');
const routeCfg = getRouteConfig('P02');
const effort = process.env.EFFORT || routeCfg.effort;
for (const d of [outDir, runsDir, resultsDir, path.join(runsDir, 'v2')]) fs.mkdirSync(d, { recursive: true });

const holdout = JSON.parse(fs.readFileSync(path.join(dir, 'holdout', 'holdout.json'), 'utf8'));
const version = 'v2';
const versionDef = { label: 'v2 — few-shot (5 ví dụ)', file: 'prompts/v2_few-shot.md' };
const templatePath = path.join(dir, versionDef.file);

console.log(
  `[P02] model=${MODEL} effort=${effort || '(default)'} — chạy ${version} (${versionDef.label}) trên holdout ${holdout.cases.length} case...`,
);

const rawResults = await mapPool(
  holdout.cases,
  async (c) => {
    const { text: prompt, template } = renderTemplateFile(templatePath, { REPORT_ID: c.id, REPORT: c.text });
    const r = await runWithValidation({
      prompt,
      promptMeta: template,
      runPrompt: (p) => runPrompt(p, { effort }),
      parse: extractJson,
      validate: (json) => validateP02(json, { expectedId: c.id, reportText: c.text }),
    });
    const evidenceStatus = r.finalJson?.evidence_status ?? null;
    const runLog = {
      task: 'P02',
      version,
      caseId: c.id,
      gold: c.category,
      model: MODEL,
      effort: effort || null,
      promptFile: `prompts/p02-bug-report-classification/${versionDef.file}`,
      template,
      timestamp: new Date().toISOString(),
      finalOk: r.finalOk,
      usedRetry: r.usedRetry,
      attempts: r.attempts,
    };
    fs.writeFileSync(path.join(runsDir, version, `${c.id}.json`), JSON.stringify(runLog, null, 2));
    return {
      version,
      id: c.id,
      gold: c.category,
      schemaOk: r.finalOk,
      reportedId: r.finalJson?.report_id ?? null,
      predicted: r.finalOk ? r.finalJson.category : null,
      evidenceStatus,
      abstained: evidenceStatus === 'insufficient_evidence',
      evidenceQuote: r.finalJson?.evidence_quote ?? null,
      finalJson: r.finalJson,
      usedRetry: r.usedRetry,
      attempts: r.attempts.length,
      durationMs: r.attempts.reduce((s, a) => s + (a.durationMs || 0), 0),
      validationErrors: r.finalOk ? [] : r.attempts[r.attempts.length - 1].validation.errors,
    };
  },
  3,
);

// Abstention probe: report intentionally lacks enough details to classify.
const probeId = 'BUG-MISSING';
const probeText = 'Có một lỗi gì đó nhưng chưa rõ hiện tượng hay khu vực.';
const { text: probePrompt, template: probeTemplate } = renderTemplateFile(templatePath, {
  REPORT_ID: probeId,
  REPORT: probeText,
});
const probeRun = await runWithValidation({
  prompt: probePrompt,
  promptMeta: probeTemplate,
  runPrompt: (p) => runPrompt(p, { effort }),
  parse: extractJson,
  validate: (json) => validateP02(json, { expectedId: probeId, reportText: probeText }),
});
const probeGot = probeRun.finalJson?.evidence_status ?? null;
const abstentionProbe = {
  report_id: probeId,
  expected: 'insufficient_evidence',
  got: probeGot,
  category: probeRun.finalJson?.category ?? null,
  ok: probeRun.finalOk && probeGot === 'insufficient_evidence' && probeRun.finalJson?.category === 'other',
  finalJson: probeRun.finalJson,
  attempts: probeRun.attempts.length,
};
if (probeRun.finalOk)
  fs.writeFileSync(path.join(outDir, `abstention-probe-${version}.json`), `${JSON.stringify(probeRun.finalJson, null, 2)}\n`);

const items = rawResults.sort((a, b) => a.id.localeCompare(b.id));
const templateMeta = JSON.parse(fs.readFileSync(path.join(runsDir, version, `${holdout.cases[0].id}.json`), 'utf8')).template;
fs.writeFileSync(
  path.join(outDir, `${version}.json`),
  JSON.stringify(
    {
      version,
      label: versionDef.label,
      model: MODEL,
      effort: effort || null,
      holdoutVersion: holdout.version,
      generatedAt: new Date().toISOString(),
      template: templateMeta,
      abstentionProbe,
      items,
    },
    null,
    2,
  ),
);

const report = buildP02V2Report(root);
const correct = items.filter((i) => i.schemaOk && i.predicted === i.gold).length;
console.log(`\n[P02] v2 accuracy=${(report.result.accuracy * 100).toFixed(1)}% (${correct}/${items.length}) schemaValid=${(report.result.schemaValidRate * 100).toFixed(0)}% retries=${report.result.usedRetry}`);
console.log(`[P02] abstention probe v2: got=${abstentionProbe.got} ok=${abstentionProbe.ok}`);
console.log(`[P02] Báo cáo: results/v2-report.md (bằng chứng P02 gốc v0→v1 giữ nguyên ở results/comparison.md)`);
process.exit(items.every((i) => i.schemaOk) && abstentionProbe.ok ? 0 : 1);
