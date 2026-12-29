#!/usr/bin/env node
// Fixed, read-only strict template renderer: missing variable raises, XML-escapes user vars, logs id/version/sha256.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
const jsonMode = args.includes('--json');
const positional = args.filter((a) => !a.startsWith('--'));
if (positional.length !== 2) {
  console.error('Usage: node render-prompt.mjs <template-file> <vars.json> [--json]');
  process.exit(2);
}
const cwd = process.cwd();
const resolveInCwd = (p) => {
  const abs = path.resolve(cwd, p);
  if (abs !== cwd && !abs.startsWith(cwd + path.sep)) {
    console.error(`Refused: path outside current working directory: ${p}`);
    process.exit(2);
  }
  return abs;
};
const tplPath = resolveInCwd(positional[0]);
const varsPath = resolveInCwd(positional[1]);
if (!fs.existsSync(tplPath) || !fs.existsSync(varsPath)) {
  console.error('Template or vars file not found');
  process.exit(2);
}
const raw = fs.readFileSync(tplPath, 'utf8').replace(/^\uFEFF/, '');
let vars;
try {
  vars = JSON.parse(fs.readFileSync(varsPath, 'utf8').replace(/^\uFEFF/, ''));
} catch (e) {
  console.error(`Invalid vars JSON: ${e.message}`);
  process.exit(2);
}
const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw);
if (!fm) {
  console.error('INVALID_TEMPLATE: missing frontmatter (--- template_id/version ---)');
  process.exit(2);
}
const meta = {};
for (const line of fm[1].split(/\r?\n/)) {
  if (!line.trim()) continue;
  const i = line.indexOf(':');
  if (i < 0) continue;
  meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
}
if (!meta.template_id || !meta.version) {
  console.error('INVALID_TEMPLATE: frontmatter requires template_id and version');
  process.exit(2);
}
const body = raw.slice(fm[0].length);
const names = [...new Set([...body.matchAll(/\{\{([A-Z0-9_]+)\}\}/g)].map((m) => m[1]))];
const missing = names.filter((n) => vars[n] === undefined || vars[n] === null || !(n in vars));
if (missing.length) {
  console.error(`MISSING_VARIABLE: ${missing.join(', ')}`);
  process.exit(2);
}
const escapeXml = (v) => String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const escaped = Object.fromEntries(names.map((n) => [n, escapeXml(vars[n])]));
const text = body.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, n) => escaped[n]);
const sha256 = crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
const template = {
  template_id: meta.template_id,
  version: meta.version,
  route: meta.route || null,
  sha256,
  placeholders: names,
  escaped_variables: names,
};
console.error(`[template] id=${template.template_id} version=${template.version} sha256=${template.sha256}`);
if (jsonMode) console.log(JSON.stringify({ template, text }, null, 2));
else console.log(text);
