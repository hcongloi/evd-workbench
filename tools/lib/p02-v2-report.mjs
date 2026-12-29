import fs from 'node:fs';
import path from 'node:path';

/** Build P02 v2 report from outputs/v2.json without re-running model calls. */
export function buildP02V2Report(root) {
  const dir = path.join(root, 'prompts', 'p02-bug-report-classification');
  const outV2 = JSON.parse(fs.readFileSync(path.join(dir, 'outputs', 'v2.json'), 'utf8'));
  const items = outV2.items || [];
  const correct = items.filter((i) => i.schemaOk && i.predicted === i.gold).length;
  const schemaValid = items.filter((i) => i.schemaOk).length;
  const abstained = items.filter((i) => i.abstained).length;
  const retries = items.filter((i) => i.usedRetry).length;

  let original = null;
  try {
    original = JSON.parse(fs.readFileSync(path.join(dir, 'results', 'comparison.json'), 'utf8'));
  } catch {}
  const frozenV0 = original?.versions?.v0 ?? null;
  const originalV1 = original?.versions?.v1 ?? null;

  const report = {
    task: 'P02 — v2 prompt validation (few-shot + P05/P06/P08 improvements)',
    generatedAt: new Date().toISOString(),
    model: outV2.model,
    effort: outV2.effort ?? null,
    holdoutVersion: outV2.holdoutVersion,
    holdoutSize: items.length,
    template: outV2.template,
    promptFile: 'prompts/p02-bug-report-classification/prompts/v2_few-shot.md',
    result: {
      total: items.length,
      correct,
      accuracy: Number((correct / items.length).toFixed(4)),
      schemaValid,
      schemaValidRate: Number((schemaValid / items.length).toFixed(4)),
      abstained,
      abstentionRate: Number((abstained / items.length).toFixed(4)),
      usedRetry: retries,
    },
    abstentionProbe: outV2.abstentionProbe ?? null,
    historicalBaseline: {
      note: 'Bằng chứng P02 gốc (v0 zero-shot → v1 few-shot, mentor đã xác nhận) giữ nguyên trong results/comparison.md; v2 kế thừa few-shot và bổ sung P05/P06/P08. Holdout không đổi.',
      v0: frozenV0 ? { accuracy: frozenV0.accuracy, correct: frozenV0.correct, total: frozenV0.total } : null,
      v1: originalV1 ? { accuracy: originalV1.accuracy, correct: originalV1.correct, total: originalV1.total } : null,
    },
    comparison: {
      accuracy_v2_minus_frozen_v0: frozenV0 ? Number(((correct / items.length) - frozenV0.accuracy).toFixed(4)) : null,
      correct_v2_minus_frozen_v0: frozenV0 ? correct - frozenV0.correct : null,
    },
  };
  fs.writeFileSync(path.join(dir, 'results', 'v2-report.json'), JSON.stringify(report, null, 2));

  const md = [];
  md.push('# P02 — Báo cáo prompt v2 (few-shot + cải thiện P05/P06/P08)');
  md.push('');
  md.push(`- Model: \`${report.model}\` · effort: \`${report.effort || 'default'}\``);
  md.push(`- Holdout cố định (không đổi): \`holdout/holdout.json\` (${report.holdoutVersion}, ${report.holdoutSize} case)`);
  md.push(`- Template v2: \`${report.template.template_id}\` v${report.template.version} · sha256 \`${report.template.sha256}\``);
  md.push(`- Prompt: \`${report.promptFile}\``);
  md.push('');
  md.push('## Kết quả v2');
  md.push('');
  md.push('| Accuracy | Đúng | Schema-valid | Abstention rate | Retry |');
  md.push('| --- | --- | --- | --- | --- |');
  md.push(
    `| ${(report.result.accuracy * 100).toFixed(1)}% | ${report.result.correct}/${report.result.total} | ${(report.result.schemaValidRate * 100).toFixed(0)}% (${report.result.schemaValid}/${report.result.total}) | ${(report.result.abstentionRate * 100).toFixed(1)}% (${report.result.abstained}/${report.result.total}) | ${report.result.usedRetry} |`,
  );
  md.push('');
  md.push('## Abstention probe');
  md.push('');
  if (report.abstentionProbe) {
    const p = report.abstentionProbe;
    md.push(`- expected \`insufficient_evidence\` → got \`${p.got}\` (category \`${p.category}\`, ok=${p.ok})`);
  }
  md.push('');
  md.push('## Đối chiếu bằng chứng P02 gốc (giữ nguyên)');
  md.push('');
  md.push(`- ${report.historicalBaseline.note}`);
  md.push(`- v0 zero-shot: ${frozenV0 ? `${(frozenV0.accuracy * 100).toFixed(1)}% (${frozenV0.correct}/${frozenV0.total})` : 'n/a'}`);
  md.push(`- v1 few-shot: ${originalV1 ? `${(originalV1.accuracy * 100).toFixed(1)}% (${originalV1.correct}/${originalV1.total})` : 'n/a'}`);
  md.push(`- v2 hiện tại: ${(report.result.accuracy * 100).toFixed(1)}% (${report.result.correct}/${report.result.total}) — chênh vs v0 đóng băng: ${report.comparison.correct_v2_minus_frozen_v0 >= 0 ? '+' : ''}${report.comparison.correct_v2_minus_frozen_v0} case`);
  md.push('');
  md.push('## Chi tiết từng case (v2)');
  md.push('');
  md.push('| Case | Gold | v2 dự đoán | evidence_status | Đúng |');
  md.push('| --- | --- | --- | --- | --- |');
  for (const i of [...items].sort((a, b) => a.id.localeCompare(b.id))) {
    md.push(`| ${i.id} | ${i.gold} | ${i.predicted ?? '(invalid)'} | ${i.evidenceStatus ?? '—'} | ${i.schemaOk && i.predicted === i.gold ? '✅' : '❌'} |`);
  }
  md.push('');
  fs.writeFileSync(path.join(dir, 'results', 'v2-report.md'), md.join('\n'));
  return report;
}
