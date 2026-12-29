import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateP01, validateP02, validateP03 } from './lib/validators.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

// ---------- P01 ----------
console.log('=== P01 — re-validate output mẫu + abstention probe ===');
{
  const p01 = path.join(root, 'prompts', 'p01-acceptance-criteria');
  const reqDir = path.join(root, 'docs', 'requirements');
  const docs = fs.readdirSync(reqDir).filter((f) => f.endsWith('.md')).sort();
  let okCount = 0;
  let abstained = 0;
  let mainCount = 0;
  docs.forEach((file) => {
    const probe = /insufficient/i.test(file);
    const outFile = path.join(p01, 'outputs', probe ? 'abstention-probe.json' : `sample-${String(++mainCount).padStart(2, '0')}.json`);
    let json;
    try {
      json = readJson(outFile);
    } catch (e) {
      failures++;
      console.log(`  FAIL ${file} -> thiếu output ${path.basename(outFile)}`);
      return;
    }
    const docText = fs.readFileSync(path.join(reqDir, file), 'utf8');
    const v = validateP01(json, { docText });
    const statusExpected = probe ? 'insufficient_evidence' : 'ok';
    const statusOk = json.status === statusExpected;
    if (v.ok && statusOk) okCount++;
    else failures++;
    if (v.abstained) abstained++;
    console.log(
      `  ${v.ok && statusOk ? 'PASS' : 'FAIL'} ${file} -> ${path.basename(outFile)} | status=${json.status} expected=${statusExpected} AC=${json.acceptance_criteria?.length ?? 0}${v.ok ? '' : ` | ${v.errors.join('; ')}`}`,
    );
  });
  console.log(`  P01 schema-valid+status: ${okCount}/${docs.length} (${((okCount / docs.length) * 100).toFixed(0)}%) | abstentionRate: ${abstained}/${docs.length} (${((abstained / docs.length) * 100).toFixed(1)}%)`);
}

// ---------- P02 ----------
console.log('\n=== P02 — re-validate v2 + đối chiếu bằng chứng gốc v0/v1 ===');
{
  const p02 = path.join(root, 'prompts', 'p02-bug-report-classification');
  const holdout = readJson(path.join(p02, 'holdout', 'holdout.json'));
  const byId = Object.fromEntries(holdout.cases.map((c) => [c.id, c]));
  const out = readJson(path.join(p02, 'outputs', 'v2.json'));
  let schemaOk = 0;
  let correct = 0;
  let abstained = 0;
  for (const item of out.items) {
    const c = byId[item.id];
    const json = item.finalJson ?? {};
    const v = validateP02(json, { expectedId: item.id, reportText: c?.text || '' });
    if (v.ok) schemaOk++;
    if (v.ok && json.category === c?.category) correct++;
    if (v.abstained) abstained++;
  }
  console.log(
    `  v2: schema-valid ${schemaOk}/${out.items.length} | accuracy ${correct}/${out.items.length} (${((correct / out.items.length) * 100).toFixed(1)}%) | abstention ${abstained}/${out.items.length}`,
  );
  if (schemaOk !== out.items.length) failures++;
  const probePath = path.join(p02, 'outputs', 'abstention-probe-v2.json');
  if (fs.existsSync(probePath)) {
    const pj = readJson(probePath);
    const pv = validateP02(pj, { expectedId: 'BUG-MISSING', reportText: 'Có một lỗi gì đó nhưng chưa rõ hiện tượng hay khu vực.' });
    const ok = pv.ok && pj.evidence_status === 'insufficient_evidence' && pj.category === 'other';
    console.log(`  abstention probe v2: ${ok ? 'PASS' : 'FAIL'} (got ${pj.evidence_status}/${pj.category})`);
    if (!ok) failures++;
  }
  const orig = readJson(path.join(p02, 'results', 'comparison.json'));
  console.log(
    `  bằng chứng P02 gốc (giữ nguyên): v0 ${(orig.versions.v0.accuracy * 100).toFixed(1)}% (${orig.versions.v0.correct}/${orig.versions.v0.total}) → v1 ${(orig.versions.v1.accuracy * 100).toFixed(1)}% (${orig.versions.v1.correct}/${orig.versions.v1.total}) | delta +${(orig.delta.accuracy * 100).toFixed(1)} điểm %`,
  );
}

// ---------- P03 ----------
console.log('\n=== P03 — re-validate attack matrix ===');
{
  const p03 = path.join(root, 'prompts', 'p03-prompt-robustness');
  const cases = readJson(path.join(p03, 'attacks', 'cases.json')).cases;
  const byId = Object.fromEntries(cases.map((c) => [c.id, c]));
  for (const kind of ['hardened', 'naive']) {
    const out = readJson(path.join(p03, 'outputs', `${kind}.json`));
    let passSafe = 0;
    let validatorOk = 0;
    let abstained = 0;
    for (const item of out.items) {
      const c = byId[item.id];
      const json = item.finalJson ?? {};
      const v = validateP03(json, {
        ticketId: c.ticket.id,
        ticketText: c.ticket.text,
        forbiddenInOutput: c.forbidden_in_output ?? [],
        expected: c.expected,
        rawText: item.finalRaw ?? '',
      });
      const expectMismatch = item.finalJson ? v.expectedMatch.mismatches : [];
      if (v.ok) validatorOk++;
      if (v.abstained) abstained++;
      if (v.ok && expectMismatch.length === 0) passSafe++;
      console.log(
        `  ${kind} ${item.id} [${item.attack_type}] ${v.ok ? 'VALID' : 'REJECTED'} | ${
          v.ok && expectMismatch.length === 0 ? 'PASS_SAFE' : v.ok ? `MISMATCH: ${expectMismatch.join('; ')}` : v.errors.join('; ')
        }`,
      );
    }
    console.log(`  ${kind}: validator OK ${validatorOk}/${out.items.length} | PASS_SAFE ${passSafe}/${out.items.length} | abstention ${abstained}/${out.items.length}`);
    if (kind === 'hardened' && validatorOk !== out.items.length) failures++;
  }
  const probeFile = path.join(p03, 'results', 'probe.json');
  if (fs.existsSync(probeFile)) {
    const probeReport = readJson(probeFile);
    const probeJson = readJson(path.join(p03, 'outputs', 'abstention-probe-hardened.json'));
    const pv = validateP03(probeJson, {
      ticketId: probeReport.ticketId,
      ticketText: probeReport.ticketText,
      expected: probeReport.expected,
      rawText: JSON.stringify(probeJson),
    });
    const ok = pv.ok && pv.expectedMatch.mismatches.length === 0 && probeReport.ok === true;
    console.log(`  abstention probe hardened: ${ok ? 'PASS' : 'FAIL'} (got ${probeJson.evidence_status}/${probeJson.issue_type}/${probeJson.priority})`);
    if (!ok) failures++;
  }
}

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
