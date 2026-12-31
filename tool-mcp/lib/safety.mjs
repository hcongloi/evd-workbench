import crypto from 'node:crypto';
import { configs } from './config.mjs';

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map((v) => canonicalJson(v)).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

export function hashCall(toolName, args) {
  return crypto.createHash('sha256').update(`${toolName}:${canonicalJson(args || {})}`).digest('hex').slice(0, 16);
}

export function redactText(text, extraSecrets = []) {
  let out = String(text ?? '');
  const cfg = configs.permissions.redaction || {};
  const replacement = cfg.replacement || '[REDACTED]';
  for (const pattern of cfg.patterns || []) {
    try {
      out = out.replace(new RegExp(pattern, 'g'), replacement);
    } catch {}
  }
  for (const secret of extraSecrets) {
    if (!secret) continue;
    out = out.split(String(secret)).join(replacement);
  }
  return out;
}

export function redactValue(value, extraSecrets = []) {
  if (typeof value === 'string') return redactText(value, extraSecrets);
  if (Array.isArray(value)) return value.map((v) => redactValue(v, extraSecrets));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactValue(v, extraSecrets);
    return out;
  }
  return value;
}

export function containsSecret(text, extraSecrets = []) {
  const raw = String(text ?? '');
  if (extraSecrets.some((s) => s && raw.includes(String(s)))) return true;
  for (const pattern of configs.permissions.redaction?.patterns || []) {
    try {
      const re = new RegExp(pattern);
      if (re.test(raw)) return true;
    } catch {}
  }
  return false;
}
