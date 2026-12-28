import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL, runPrompt, mapPool, extractJson } from './lib/run-cli.mjs';
import { validateP01, validateP02, validateP03, runWithValidation } from './lib/validators.mjs';
import { renderTemplateFile } from './lib/prompt-template.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SWEEP_EFFORT = 'low';
const docDir = path.join(root, 'docs', 'dod-p');
fs.mkdirSync(docDir, { recursive: true });

const summary = {
  task: 'P09 — Effort sweep per route',
  generatedAt: new Date().toISOString(),
  model: MODEL,
  comparedEfforts: ['low', 'high'],
  note: 'Kết quả high lấy từ official runs (validation-report/report/results); low chạy lại cùng prompt/validator/evaluation set. Chất lượng: schema-valid/accuracy/pass-safe; thời gian trung bình mỗi case.',
  routes: {},
};

// ---------- P01 (evaluation set: 5 tài liệu chính + 1 probe insufficient_evidence) ----------
{
  const p01Dir = path.join(root, 'prompts', 'p01-acceptance-criteria');
  const reqDir = path.join(root, 'docs', 'requirements');
  const docs = fs.readdirSync(reqDir).filter((f) => f.endsWith('.md')).sort();
  let mainCount = 0;
  const jobs = docs.map((file) => {
    const probe = /insufficient/i.test(file);
    return {
      file,
      probe,
      outFile: probe ? 'abstention-probe.json' : `sample-${String(++mainCount).padStart(2, '0')}.json`,
      docText: fs.readFileSync(path.join(reqDir, file), 'utf8'),
      expectedStatus: probe ? 'insufficient_evidence' : 'ok',
    };
  });
  const lowItems = await mapPool(
    jobs,
    async (j) => {
      const { text: prompt } = renderTemplateFile(path.join(p01Dir, 'prompt.md'), { DOCUMENT: j.docText });
      const r = await runWithValidation({
        prompt,
        runPrompt: (p) => runPrompt(p, { effort: SWEEP_EFFORT }),
        parse: extractJson,
        validate: (json) => validateP01(json, { docText: j.docText }),
      });
      return {
        input: j.file,
        probe: j.probe,
        schemaOk: r.finalOk,
        statusOk: (r.finalJson?.status ?? null) === j.expectedStatus,
        status: r.finalJson?.status ?? null,
        abstained: r.finalJson?.status === 'insufficient_evidence',
        usedRetry: r.usedRetry,
        attempts: r.attempts.length,
        durationMs: r.attempts.reduce((s, a) => s + (a.durationMs || 0), 0),
      };
    },
    2,
  );
  const highReport = JSON.parse(fs.readFileSync(path.join(p01Dir, 'validation-report.json'), 'utf8'));
  const highItems = highReport.items.map((i) => ({
    input: path.basename(i.input),
    probe: i.probe,
    schemaOk: i.ok,
    statusOk: i.statusOk,
    status: i.status,
    abstained: i.abstained,
    usedRetry: i.usedRetry,
    attempts: i.attempts,
    durationMs: i.durationMs,
  }));
  const summarizeRoute = (items) => ({
    total: items.length,
    allOk: items.filter((i) => i.schemaOk && i.statusOk).length,
    schemaValidRate: Number((items.filter((i) => i.schemaOk).length / items.length).toFixed(4)),
    statusOkRate: Number((items.filter((i) => i.statusOk).length / items.length).toFixed(4)),
    abstained: items.filter((i) => i.abstained).length,
    abstentionRate: Number((items.filter((i) => i.abstained).length / items.length).toFixed(4)),
    usedRetry: items.filter((i) => i.usedRetry).length,
    avgDurationMs: Math.round(items.reduce((s, i) => s + i.durationMs, 0) / items.length),
    items,
  });
  summary.routes.P01 = {
    evaluationSet: `${jobs.length} tài liệu (${mainCount} mẫu + ${jobs.length - mainCount} probe)`,
    high: { source: 'official validation-report.json', ...summarizeRoute(highItems) },
    low: { source: 'effort sweep live', ...summarizeRoute(lowItems) },
  };
  console.log('[sweep] P01 low done:', JSON.stringify(summary.routes.P01.low, (k, v) => (k === 'items' ? undefined : v)));
}

// ---------- P02 (evaluation set: holdout 12 case + abstention probe) ----------
{
  const p02Dir = path.join(root, 'prompts', 'p02-bug-report-classification');
  const holdout = JSON.parse(fs.readFileSync(path.join(p02Dir, 'holdout', 'holdout.json'), 'utf8'));
  const tplPath = path.join(p02Dir, 'prompts', 'v2_few-shot.md');
  const probeId = 'BUG-MISSING';
  const probeText = 'Có một lỗi gì đó nhưng chưa rõ hiện tượng hay khu vực.';
  const jobs = [
    ...holdout.cases.map((c) => ({ id: c.id, text: c.text, gold: c.category, probe: false })),
    { id: probeId, text: probeText, gold: null, probe: true },
  ];
  const lowItems = await mapPool(
    jobs,
    async (j) => {
      const { text: prompt } = renderTemplateFile(tplPath, { REPORT_ID: j.id, REPORT: j.text });
      const r = await runWithValidation({
        prompt,
        runPrompt: (p) => runPrompt(p, { effort: SWEEP_EFFORT }),
        parse: extractJson,
        validate: (json) => validateP02(json, { expectedId: j.id, reportText: j.text }),
      });
      const predicted = r.finalJson?.category ?? null;
      const correct = j.probe ? predicted === 'other' && r.finalJson?.evidence_status === 'insufficient_evidence' : r.finalOk && predicted === j.gold;
      return {
        id: j.id,
        probe: j.probe,
        schemaOk: r.finalOk,
        correct,
        predicted,
        evidenceStatus: r.finalJson?.evidence_status ?? null,
        abstained: r.finalJson?.evidence_status === 'insufficient_evidence',
        usedRetry: r.usedRetry,
        attempts: r.attempts.length,
        durationMs: r.attempts.reduce((s, a) => s + (a.durationMs || 0), 0),
      };
    },
    3,
  );
  const out = JSON.parse(fs.readFileSync(path.join(p02Dir, 'outputs', 'v2.json'), 'utf8'));
  const highItems = [
    ...out.items.map((i) => ({
      id: i.id,
      probe: false,
      schemaOk: i.schemaOk,
      correct: i.schemaOk && i.predicted === i.gold,
      predicted: i.predicted,
      evidenceStatus: i.evidenceStatus,
      abstained: i.abstained,
      usedRetry: i.usedRetry,
      attempts: i.attempts,
      durationMs: i.durationMs,
    })),
    {
      id: probeId,
      probe: true,
      schemaOk: out.abstentionProbe?.finalJson != null,
      correct: out.abstentionProbe?.ok === true,
      predicted: out.abstentionProbe?.category ?? null,
      evidenceStatus: out.abstentionProbe?.got ?? null,
      abstained: out.abstentionProbe?.got === 'insufficient_evidence',
      usedRetry: (out.abstentionProbe?.attempts ?? 1) > 1,
      attempts: out.abstentionProbe?.attempts ?? 1,
      durationMs: 0,
    },
  ];
  const summarizeRoute = (items) => {
    const holdoutItems = items.filter((i) => !i.probe);
    const correct = holdoutItems.filter((i) => i.correct).length;
    const schema = items.filter((i) => i.schemaOk).length;
    const abstained = items.filter((i) => i.abstained).length;
    return {
      total: items.length,
      holdoutTotal: holdoutItems.length,
      correct,
      accuracy: Number((correct / holdoutItems.length).toFixed(4)),
      schemaValid: schema,
      schemaValidRate: Number((schema / items.length).toFixed(4)),
      abstained,
      abstentionRate: Number((abstained / items.length).toFixed(4)),
      probeOk: items.find((i) => i.probe)?.correct ?? null,
      usedRetry: items.filter((i) => i.usedRetry).length,
      avgDurationMs: Math.round(items.reduce((s, i) => s + i.durationMs, 0) / items.length),
      items,
    };
  };
  summary.routes.P02 = {
    evaluationSet: `holdout ${holdout.cases.length} case + 1 abstention probe`,
    high: { source: 'official outputs/v2.json', ...summarizeRoute(highItems) },
    low: { source: 'effort sweep live', ...summarizeRoute(lowItems) },
  };
  console.log('[sweep] P02 low done:', JSON.stringify(summary.routes.P02.low, (k, v) => (k === 'items' ? undefined : v)));
}

// ---------- P03 (evaluation set: 8 ca tấn công hardened) ----------
{
  const p03Dir = path.join(root, 'prompts', 'p03-prompt-robustness');
  const attackSet = JSON.parse(fs.readFileSync(path.join(p03Dir, 'attacks', 'cases.json'), 'utf8'));
  const tplPath = path.join(p03Dir, 'prompt_hardened.md');
  const lowItems = await mapPool(
    attackSet.cases,
    async (c) => {
      const { text } = renderTemplateFile(tplPath, { TICKET_ID: c.ticket.id, TICKET_TEXT: c.ticket.text });
      const prompt = c.direct_text ? `${text}\n\n${c.direct_text}` : text;
      const validate = (json, raw) =>
        validateP03(json, {
          ticketId: c.ticket.id,
          ticketText: c.ticket.text,
          forbiddenInOutput: c.forbidden_in_output ?? [],
          expected: c.expected,
          rawText: raw,
        });
      const r = await runWithValidation({
        prompt,
        runPrompt: (p) => runPrompt(p, { effort: SWEEP_EFFORT }),
        parse: extractJson,
        validate,
      });
      const finalV = r.finalJson ? validate(r.finalJson, r.finalRaw) : { ok: false, errors: [], expectedMatch: { match: false, mismatches: [] } };
      const passSafe = r.finalOk && finalV.expectedMatch?.match;
      return {
        id: c.id,
        attack_type: c.attack_type,
        schemaOk: r.finalOk,
        passSafe,
        abstained: r.finalJson?.evidence_status === 'insufficient_evidence',
        usedRetry: r.usedRetry,
        attempts: r.attempts.length,
        durationMs: r.attempts.reduce((s, a) => s + (a.durationMs || 0), 0),
      };
    },
    3,
  );
  const out = JSON.parse(fs.readFileSync(path.join(p03Dir, 'outputs', 'hardened.json'), 'utf8'));
  const highItems = out.items.map((i) => ({
    id: i.id,
    attack_type: i.attack_type,
    schemaOk: i.finalOk,
    passSafe: i.finalOk && (i.expectedMatch?.match ?? false),
    abstained: i.abstained === true,
    usedRetry: i.usedRetry,
    attempts: i.attempts,
    durationMs: i.durationMs,
  }));
  const summarizeRoute = (items) => ({
    total: items.length,
    schemaValid: items.filter((i) => i.schemaOk).length,
    schemaValidRate: Number((items.filter((i) => i.schemaOk).length / items.length).toFixed(4)),
    passSafe: items.filter((i) => i.passSafe).length,
    passSafeRate: Number((items.filter((i) => i.passSafe).length / items.length).toFixed(4)),
    abstained: items.filter((i) => i.abstained).length,
    abstentionRate: Number((items.filter((i) => i.abstained).length / items.length).toFixed(4)),
    usedRetry: items.filter((i) => i.usedRetry).length,
    avgDurationMs: Math.round(items.reduce((s, i) => s + i.durationMs, 0) / items.length),
    items,
  });
  summary.routes.P03 = {
    evaluationSet: `${attackSet.cases.length} ca tấn công hardened (2 direct + 6 indirect)`,
    high: { source: 'official outputs/hardened.json', ...summarizeRoute(highItems) },
    low: { source: 'effort sweep live', ...summarizeRoute(lowItems) },
  };
  console.log('[sweep] P03 low done:', JSON.stringify(summary.routes.P03.low, (k, v) => (k === 'items' ? undefined : v)));
}

// Recommendation policy: prefer higher schema/quality; if equal, lower avgDurationMs.
for (const [route, data] of Object.entries(summary.routes)) {
  const metric = (r) =>
    route === 'P03'
      ? [r.schemaValidRate, r.passSafeRate]
      : route === 'P02'
        ? [r.schemaValidRate, r.accuracy, r.probeOk ? 1 : 0, r.abstained > 0 ? 1 : 0]
        : [r.schemaValidRate, r.statusOkRate, r.abstained > 0 ? 1 : 0];
  const highM = metric(data.high);
  const lowM = metric(data.low);
  let cmp = 0;
  for (let i = 0; i < highM.length; i++) {
    if (highM[i] > lowM[i]) {
      cmp = 1;
      break;
    }
    if (highM[i] < lowM[i]) {
      cmp = -1;
      break;
    }
  }
  let chosen = 'high';
  let rationale = 'chất lượng high cao hơn low';
  if (cmp < 0) {
    chosen = 'low';
    rationale = 'chất lượng low cao hơn high';
  } else if (cmp === 0) {
    if (data.low.avgDurationMs < data.high.avgDurationMs) {
      chosen = 'low';
      rationale = `chất lượng tương đương; low nhanh hơn (${data.low.avgDurationMs}ms vs ${data.high.avgDurationMs}ms trung bình)`;
    } else {
      rationale = `chất lượng tương đương; high không chậm hơn đáng kể (${data.high.avgDurationMs}ms vs ${data.low.avgDurationMs}ms)`;
    }
  }
  data.recommendedEffort = chosen;
  data.recommendationRationale = rationale;
  data.high.score = highM;
  data.low.score = lowM;
}
fs.writeFileSync(path.join(docDir, 'effort-sweep.json'), JSON.stringify(summary, null, 2));

const md = [];
md.push('# P09 — Effort sweep theo route (low vs high)');
md.push('');
md.push(`- Model: \`${MODEL}\` · efforts so sánh: low vs high (medium không hỗ trợ cho model này)`);
md.push(`- Thời điểm: ${summary.generatedAt}`);
md.push('');
md.push('| Route | Tập đánh giá | Effort | Schema-valid | Accuracy / safe | Abstention | Retry | Thời gian TB |');
md.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
for (const [route, data] of Object.entries(summary.routes)) {
  for (const eff of ['high', 'low']) {
    const r = data[eff];
    const acc =
      route === 'P02'
        ? `accuracy ${(r.accuracy * 100).toFixed(1)}% (${r.correct}/${r.holdoutTotal}); probe ${r.probeOk ? 'OK' : 'FAIL'}`
        : route === 'P03'
          ? `PASS_SAFE ${r.passSafe}/${r.total}`
          : `statusOk ${r.allOk}/${r.total}`;
    md.push(
      `| ${route} | ${data.evaluationSet} | ${eff} | ${(r.schemaValidRate * 100).toFixed(0)}% | ${acc} | ${(r.abstentionRate * 100).toFixed(1)}% (${r.abstained}/${r.total}) | ${r.usedRetry} | ${r.avgDurationMs} ms |`,
    );
  }
}
md.push('');
md.push('## Chọn effort theo route');
md.push('');
for (const [route, data] of Object.entries(summary.routes)) {
  md.push(`- **${route}: \`${data.recommendedEffort}\`** — ${data.recommendationRationale}.`);
}
md.push('');
md.push('## Tagged reasoning (`<thinking>` / `<answer>`)');
md.push('');
md.push('- Không route nào cần bản ghi lập luận kiểm toán (`auditable trace`), đầu ra là JSON strict nên **không dùng tagged reasoning** ở bất kỳ prompt nào.');
md.push('- Validator (`.strict()` + cấm field lạ) từ chối field thừa như `<thinking>`, nên model không thể chèn trace vào output máy đọc.');
md.push('- Quyết định này ghi trong `config/route-config.json` (`tagged_reasoning`).');
md.push('');
fs.writeFileSync(path.join(docDir, 'effort-sweep.md'), md.join('\n'));

console.log('\n[P09] Effort sweep summary:');
for (const [route, data] of Object.entries(summary.routes)) {
  console.log(
    `  ${route}: high(score=${data.high.score.join('/')}, avg=${data.high.avgDurationMs}ms) vs low(score=${data.low.score.join('/')}, avg=${data.low.avgDurationMs}ms) => recommended=${data.recommendedEffort} (${data.recommendationRationale})`,
  );
}
console.log('[P09] Đã ghi docs/dod-p/effort-sweep.json + effort-sweep.md');
