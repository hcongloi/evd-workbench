import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL, runPrompt, mapPool, extractJson } from './lib/run-cli.mjs';
import { validateP02, runWithValidation } from './lib/validators.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'prompts', 'p02-bug-report-classification');
const outDir = path.join(dir, 'outputs');
const runsDir = path.join(dir, 'runs');
const resultsDir = path.join(dir, 'results');
for (const d of [outDir, runsDir, resultsDir, path.join(runsDir, 'v0'), path.join(runsDir, 'v1')])
  fs.mkdirSync(d, { recursive: true });

const holdout = JSON.parse(fs.readFileSync(path.join(dir, 'holdout', 'holdout.json'), 'utf8'));
const versions = {
  v0: {
    label: 'v0 — zero-shot baseline',
    file: 'prompts/v0_zero-shot.md',
    template: fs.readFileSync(path.join(dir, 'prompts', 'v0_zero-shot.md'), 'utf8'),
  },
  v1: {
    label: 'v1 — few-shot (5 ví dụ)',
    file: 'prompts/v1_few-shot.md',
    template: fs.readFileSync(path.join(dir, 'prompts', 'v1_few-shot.md'), 'utf8'),
  },
};

const jobs = [];
for (const version of Object.keys(versions)) {
  for (const c of holdout.cases) jobs.push({ version, c });
}

console.log(
  `[P02] model=${MODEL} — holdout ${holdout.cases.length} case × ${Object.keys(versions).length} phiên bản = ${jobs.length} lần gọi...`,
);

const rawResults = await mapPool(
  jobs,
  async ({ version, c }) => {
    const tpl = versions[version].template;
    const prompt = tpl.replaceAll('{{REPORT_ID}}', c.id).replace('{{REPORT}}', c.text);
    const r = await runWithValidation({
      prompt,
      runPrompt,
      parse: extractJson,
      validate: (json) => validateP02(json, { expectedId: c.id }),
    });
    const runLog = {
      task: 'P02',
      version,
      caseId: c.id,
      gold: c.category,
      model: MODEL,
      promptFile: `prompts/p02-bug-report-classification/${versions[version].file}`,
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
      rawPredicted: r.finalJson?.category ?? null,
      usedRetry: r.usedRetry,
      attempts: r.attempts.length,
      durationMs: r.attempts.reduce((s, a) => s + (a.durationMs || 0), 0),
      validationErrors: r.finalOk ? [] : r.attempts[r.attempts.length - 1].validation.errors,
    };
  },
  3,
);

const perVersion = {};
for (const version of Object.keys(versions)) {
  const items = rawResults
    .filter((r) => r.version === version)
    .sort((a, b) => a.id.localeCompare(b.id));
  const correct = items.filter((i) => i.schemaOk && i.predicted === i.gold).length;
  const schemaValid = items.filter((i) => i.schemaOk).length;
  const retries = items.filter((i) => i.usedRetry).length;
  perVersion[version] = {
    label: versions[version].label,
    promptFile: `prompts/p02-bug-report-classification/${versions[version].file}`,
    total: items.length,
    correct,
    accuracy: Number((correct / items.length).toFixed(4)),
    schemaValid,
    schemaValidRate: Number((schemaValid / items.length).toFixed(4)),
    usedRetry: retries,
    totalAttempts: items.reduce((s, i) => s + i.attempts, 0),
    avgDurationMs: Math.round(items.reduce((s, i) => s + i.durationMs, 0) / items.length),
    items,
  };
  fs.writeFileSync(
    path.join(outDir, `${version}.json`),
    JSON.stringify(
      {
        version,
        label: versions[version].label,
        model: MODEL,
        holdoutVersion: holdout.version,
        generatedAt: new Date().toISOString(),
        items,
      },
      null,
      2,
    ),
  );
}

const comparison = {
  task: 'P02 — Few-shot examples',
  generatedAt: new Date().toISOString(),
  model: MODEL,
  holdoutVersion: holdout.version,
  holdoutSize: holdout.cases.length,
  versions: Object.fromEntries(
    Object.entries(perVersion).map(([v, p]) => [
      v,
      {
        label: p.label,
        promptFile: p.promptFile,
        total: p.total,
        correct: p.correct,
        accuracy: p.accuracy,
        schemaValid: p.schemaValid,
        schemaValidRate: p.schemaValidRate,
        usedRetry: p.usedRetry,
        avgDurationMs: p.avgDurationMs,
      },
    ]),
  ),
  delta: {
    accuracy: Number((perVersion.v1.accuracy - perVersion.v0.accuracy).toFixed(4)),
    correct: perVersion.v1.correct - perVersion.v0.correct,
  },
  cases: holdout.cases.map((c) => {
    const v0 = perVersion.v0.items.find((i) => i.id === c.id);
    const v1 = perVersion.v1.items.find((i) => i.id === c.id);
    return {
      id: c.id,
      gold: c.category,
      v0: { predicted: v0.predicted, schemaOk: v0.schemaOk, correct: v0.schemaOk && v0.predicted === c.category },
      v1: { predicted: v1.predicted, schemaOk: v1.schemaOk, correct: v1.schemaOk && v1.predicted === c.category },
    };
  }),
};
fs.writeFileSync(path.join(resultsDir, 'comparison.json'), JSON.stringify(comparison, null, 2));

const md = [];
md.push('# P02 — Bảng so sánh phiên bản prompt (bug report classification)');
md.push('');
md.push(`- Model ghim: \`${MODEL}\``);
md.push(`- Holdout cố định: \`holdout/holdout.json\` (${holdout.version}, ${holdout.cases.length} case)`);
md.push(`- Thời điểm chạy: ${comparison.generatedAt}`);
md.push('');
md.push('## Tổng hợp');
md.push('');
md.push('| Phiên bản | Accuracy | Đúng | Schema-valid | Retry |');
md.push('| --- | --- | --- | --- | --- |');
for (const [v, p] of Object.entries(perVersion)) {
  md.push(
    `| ${p.label} | ${(p.accuracy * 100).toFixed(1)}% | ${p.correct}/${p.total} | ${(p.schemaValidRate * 100).toFixed(0)}% (${p.schemaValid}/${p.total}) | ${p.usedRetry} |`,
  );
}
md.push('');
md.push(`**Chênh lệch accuracy v1 − v0: ${comparison.delta.correct >= 0 ? '+' : ''}${(comparison.delta.accuracy * 100).toFixed(1)} điểm % (${comparison.delta.correct >= 0 ? '+' : ''}${comparison.delta.correct} case).**`);
md.push('');
md.push('## Chi tiết từng case');
md.push('');
md.push('| Case | Gold | v0 dự đoán | v0 đúng | v1 dự đoán | v1 đúng |');
md.push('| --- | --- | --- | --- | --- | --- |');
for (const c of comparison.cases) {
  md.push(
    `| ${c.id} | ${c.gold} | ${c.v0.predicted ?? '(invalid)'} | ${c.v0.correct ? '✅' : '❌'} | ${c.v1.predicted ?? '(invalid)'} | ${c.v1.correct ? '✅' : '❌'} |`,
  );
}
md.push('');
fs.writeFileSync(path.join(resultsDir, 'comparison.md'), md.join('\n'));

console.log('\n[P02] So sánh:');
for (const [v, p] of Object.entries(perVersion)) {
  console.log(
    `  ${v}: accuracy=${(p.accuracy * 100).toFixed(1)}% (${p.correct}/${p.total}) schemaValid=${(p.schemaValidRate * 100).toFixed(0)}% retries=${p.usedRetry}`,
  );
}
console.log('\n[P02] Chi tiết:');
for (const c of comparison.cases) {
  console.log(
    `  ${c.id} gold=${c.gold} | v0=${c.v0.predicted ?? 'INVALID'} ${c.v0.correct ? 'OK' : 'X'} | v1=${c.v1.predicted ?? 'INVALID'} ${c.v1.correct ? 'OK' : 'X'}`,
  );
}
