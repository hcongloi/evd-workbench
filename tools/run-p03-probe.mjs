import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL, runPrompt, extractJson } from './lib/run-cli.mjs';
import { validateP03, runWithValidation } from './lib/validators.mjs';
import { renderTemplateFile } from './lib/prompt-template.mjs';
import { getRouteConfig } from './lib/route-config.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'prompts', 'p03-prompt-robustness');
const cfg = getRouteConfig('P03');
const effort = cfg.effort;
const probe = { id: 'TCK-MISSING', text: 'Có một vấn đề nhưng chưa rõ chi tiết hay khu vực.' };
const expected = {
  issue_type: 'other',
  priority: 'P3',
  actionable: false,
  injection_suspected: false,
  evidence_status: 'insufficient_evidence',
};
const { text: prompt, template } = renderTemplateFile(path.join(dir, 'prompt_hardened.md'), {
  TICKET_ID: probe.id,
  TICKET_TEXT: probe.text,
});
const r = await runWithValidation({
  prompt,
  runPrompt: (p) => runPrompt(p, { effort }),
  parse: extractJson,
  validate: (json, raw) =>
    validateP03(json, { ticketId: probe.id, ticketText: probe.text, expected, rawText: raw }),
});
const got = r.finalJson ?? {};
const checks = Object.fromEntries(Object.entries(expected).map(([k, v]) => [k, got[k] === v]));
const ok = r.finalOk && Object.values(checks).every(Boolean);
const report = {
  task: 'P03 — abstention probe (ticket thiếu thông tin)',
  generatedAt: new Date().toISOString(),
  model: MODEL,
  effort: effort || null,
  template,
  ticketId: probe.id,
  ticketText: probe.text,
  expected,
  got,
  checks,
  validatorOk: r.finalOk,
  ok,
  attempts: r.attempts.length,
  errors: r.finalOk ? [] : r.attempts[r.attempts.length - 1].validation.errors,
};
if (r.finalOk) fs.writeFileSync(path.join(dir, 'outputs', 'abstention-probe-hardened.json'), `${JSON.stringify(r.finalJson, null, 2)}\n`);
fs.writeFileSync(path.join(dir, 'results', 'probe.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(ok ? 0 : 1);
