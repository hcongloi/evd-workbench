import fs from 'node:fs';
import crypto from 'node:crypto';

export class TemplateRenderError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'TemplateRenderError';
    this.code = code;
  }
}

/** Escape XML text so user data cannot open/close prompt tags or break the block boundary. */
export function escapeXmlText(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

/** Parse a prompt template: YAML-like frontmatter (simple key: value) + body. */
export function parseTemplate(raw) {
  const text = String(raw ?? '').replace(/^\uFEFF/, '');
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) throw new TemplateRenderError('INVALID_TEMPLATE', 'Template thiếu frontmatter (--- ... ---)');
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const idx = line.indexOf(':');
    if (idx < 0) throw new TemplateRenderError('INVALID_TEMPLATE', `Frontmatter không hợp lệ: ${line}`);
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    meta[key] = val;
  }
  const body = text.slice(m[0].length);
  if (!meta.template_id) throw new TemplateRenderError('INVALID_TEMPLATE', 'Thiếu template_id trong frontmatter');
  if (!meta.version) throw new TemplateRenderError('INVALID_TEMPLATE', 'Thiếu version trong frontmatter');
  return { meta, body };
}

const PLACEHOLDER_RE = /\{\{([A-Z0-9_]+)\}\}/g;

/**
 * Render a template string with strict variable checking and XML escaping.
 * A missing/null variable raises TemplateRenderError (code MISSING_VARIABLE).
 * Variables are substituted in one pass (values are never re-scanned).
 */
export function renderTemplate(raw, vars = {}) {
  const { meta, body } = parseTemplate(raw);
  const placeholders = [];
  const escapedVars = [];
  const missing = [];
  for (const m of body.matchAll(PLACEHOLDER_RE)) {
    if (!placeholders.includes(m[1])) placeholders.push(m[1]);
  }
  for (const name of placeholders) {
    if (!Object.prototype.hasOwnProperty.call(vars, name) || vars[name] === undefined || vars[name] === null) {
      missing.push(name);
    }
  }
  if (missing.length) {
    throw new TemplateRenderError('MISSING_VARIABLE', `Thiếu biến template: ${missing.join(', ')}`);
  }
  const escaped = {};
  for (const name of placeholders) {
    escaped[name] = escapeXmlText(vars[name]);
    escapedVars.push(name);
  }
  const text = body.replace(PLACEHOLDER_RE, (_, name) => escaped[name]);
  const sha256 = crypto.createHash('sha256').update(String(raw).replace(/^\uFEFF/, ''), 'utf8').digest('hex');
  return {
    text,
    template: {
      template_id: meta.template_id,
      version: meta.version,
      route: meta.route || null,
      sha256,
      placeholders,
      escaped_variables: escapedVars,
    },
  };
}

/** Read a template file from disk, render it, and return text + metadata (id, version, hash). */
export function renderTemplateFile(filePath, vars = {}) {
  const raw = fs.readFileSync(filePath, 'utf8');
  return renderTemplate(raw, vars);
}
