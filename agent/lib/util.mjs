import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { validateSchema } from '../../tool-mcp/lib/validate.mjs';

export const agentDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const repoRoot = path.resolve(agentDir, '..');
export { validateSchema };

export function readJson(relPath, fallback = null) {
  const p = path.isAbsolute(relPath) ? relPath : path.join(agentDir, relPath);
  if (!fs.existsSync(p)) return fallback;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function writeJson(absPath, obj) {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, JSON.stringify(obj, null, 2) + '\n');
}

export function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
  return p;
}

export function cleanDir(p) {
  fs.rmSync(p, { recursive: true, force: true });
  fs.mkdirSync(p, { recursive: true });
  return p;
}

export function evidencePath(file) {
  return path.join(agentDir, 'evidence', file);
}

export function writeEvidence(file, content) {
  const p = evidencePath(file);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const text = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
  fs.writeFileSync(p, text.endsWith('\n') ? text : text + '\n');
  return path.join('agent/evidence', file);
}

export function slug(s) {
  return String(s ?? '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '') || 'x';
}

export function estimateTokens(value) {
  const s = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return Math.max(1, Math.ceil(s.length / 4));
}

export function hashText(value) {
  return crypto.createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
}

export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export function nowIso() {
  return new Date().toISOString();
}

export function formatValidationErrors(errors) {
  return errors.map((e) => `${e.path}: ${e.message}${e.hint ? ` (${e.hint})` : ''}`).join('; ');
}

export function validateOrThrow(schema, value, label = 'value') {
  const errors = validateSchema(schema, value, '$');
  if (errors.length) throw new Error(`${label} failed schema validation: ${formatValidationErrors(errors)}`);
  return true;
}

export function resolveInside(baseDir, relPath) {
  const base = path.resolve(baseDir);
  const abs = path.resolve(base, relPath);
  if (!abs.startsWith(base + path.sep) && abs !== base) {
    throw new Error(`PATH_OUTSIDE_WORKSPACE: "${relPath}" resolves outside the allowed workspace (${base}). Use a relative path inside the workspace.`);
  }
  return abs;
}
