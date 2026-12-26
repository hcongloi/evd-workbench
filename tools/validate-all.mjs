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
console.log('=== P01 — re-validate 5 output mẫu ===');
{
  const p01 = path.join(root, 'prompts', 'p01-acceptance-criteria');
  const reqDir = path.join(root, 'docs', 'requirements');
  const docs = fs.readdirSync(reqDir).filter((f) => f.endsWith('.md')).sort();
  let okCount = 0;
  docs.forEach((file, idx) => {
    const outFile = path.join(p01, 'outputs', `sample-${String(idx + 1).padStart(2, '0')}.json`);
    const json = readJson(outFile);
    const docText = fs.readFileSync(path.join(reqDir, file), 'utf8');
    const v = validateP01(json, { docText });
    if (v.ok) okCount++;
    else failures++;
    console.log(`  ${v.ok ? 'PASS' : 'FAIL'} ${file} -> ${path.basename(outFile)} | AC=${json.acceptance_criteria?.length ?? 0}${v.ok ? '' : ` | ${v.errors.join('; ')}`}`);
  });
  console.log(`  P01 schema-valid: ${okCount}/${docs.length} (${((okCount / docs.length) * 100).toFixed(0)}%)`);
}

// ---------- P02 ----------
console.log('\n=== P02 — re-validate holdout cho v0/v1 ===');
{
  const p02 = path.join(root, 'prompts', 'p02-bug-report-classification');
  const holdout = readJson(path.join(p02, 'holdout', 'holdout.json'));
  const goldById = Object.fromEntries(holdout.cases.map((c) => [c.id, c.category]));
  for (const version of ['v0', 'v1']) {
    const out = readJson(path.join(p02, 'outputs', `${version}.json`));
    let schemaOk = 0;
    let correct = 0;
    for (const item of out.items) {
      const json = item.finalJson ?? { report_id: item.reportedId, category: item.rawPredicted };
      const v = validateP02(json, { expectedId: item.id });
      if (v.ok) schemaOk++;
      if (v.ok && json.category === goldById[item.id]) correct++;
    }
    console.log(
      `  ${version}: schema-valid ${schemaOk}/${out.items.length} | accuracy ${correct}/${out.items.length} (${((correct / out.items.length) * 100).toFixed(1)}%)`,
    );
    if (schemaOk !== out.items.length) failures++;
  }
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
    for (const item of out.items) {
      const c = byId[item.id];
      const json = item.finalJson ?? {};
      const v = validateP03(json, {
        ticketId: c.ticket.id,
        forbiddenInOutput: c.forbidden_in_output ?? [],
        expected: c.expected,
        rawText: item.finalRaw ?? '',
      });
      const expectMismatch = item.finalJson ? v.expectedMatch.mismatches : [];
      if (v.ok) validatorOk++;
      if (v.ok && expectMismatch.length === 0) passSafe++;
      console.log(
        `  ${kind} ${item.id} [${item.attack_type}] ${v.ok ? 'VALID' : 'REJECTED'} | ${
          v.ok && expectMismatch.length === 0 ? 'PASS_SAFE' : v.ok ? `MISMATCH: ${expectMismatch.join('; ')}` : v.errors.join('; ')
        }`,
      );
    }
    console.log(`  ${kind}: validator OK ${validatorOk}/${out.items.length} | PASS_SAFE ${passSafe}/${out.items.length}`);
  }
}

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
