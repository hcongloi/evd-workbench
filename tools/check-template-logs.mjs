import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''), 'utf8').digest('hex');

const groups = [
  { name: 'P01 official runs', dir: 'prompts/p01-acceptance-criteria/runs', prompt: 'prompts/p01-acceptance-criteria/prompt.md' },
  { name: 'P02 v2 runs', dir: 'prompts/p02-bug-report-classification/runs/v2', prompt: 'prompts/p02-bug-report-classification/prompts/v2_few-shot.md' },
  { name: 'P03 hardened runs', dir: 'prompts/p03-prompt-robustness/runs/hardened', prompt: 'prompts/p03-prompt-robustness/prompt_hardened.md' },
  { name: 'P03 naive runs', dir: 'prompts/p03-prompt-robustness/runs/naive', prompt: 'prompts/p03-prompt-robustness/naive_baseline.md' },
];
let checked = 0;
let failures = 0;
console.log('== Template id/version/hash logged on every call ==');
for (const g of groups) {
  const dir = path.join(root, g.dir);
  const expectedHash = sha(path.join(root, g.prompt));
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
  let ok = 0;
  for (const f of files) {
    const log = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const t = log.template || log.promptTemplate;
    const good = Boolean(t && t.template_id && t.version && t.sha256 === expectedHash && log.effort);
    if (good) ok++;
    else {
      failures++;
      console.log(`  FAIL ${g.dir}/${f}: template=${JSON.stringify(t)} effort=${log.effort}`);
    }
    checked++;
  }
  console.log(`  ${ok === files.length ? 'PASS' : 'FAIL'} ${g.name}: ${ok}/${files.length} log có template_id/version + sha256 khớp file (${expectedHash.slice(0, 12)}…) + effort`);
  if (files.length === 0) failures++;
}
console.log(`\nTotal logs checked: ${checked} | failures: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
