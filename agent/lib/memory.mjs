import fs from 'node:fs';
import path from 'node:path';
import { slug, readJson, writeJson, ensureDir, nowIso } from './util.mjs';
import { runtimeConfig } from './guardrails.mjs';

const SECRET_PATTERNS = [
  /\btok_[A-Za-z0-9_]{6,}/i,
  /\bsk-[A-Za-z0-9_-]{6,}/i,
  /\bghp_[A-Za-z0-9]{6,}/i,
  /Bearer\s+[A-Za-z0-9._-]+/i,
  /password\s*[:=]/i,
  /api[_-]?key\s*[:=]/i,
];

export function containsCredential(text) {
  const s = String(text ?? '');
  return SECRET_PATTERNS.some((re) => re.test(s));
}

export class MemoryStore {
  constructor({ rootDir, tenant, user }) {
    if (!tenant || !user) throw new Error('MEMORY_SCOPE_REQUIRED: long-term memory is scoped per tenant and user; both must be supplied.');
    this.rootDir = rootDir || path.join(process.cwd(), runtimeConfig.memory.root);
    this.tenant = tenant;
    this.user = user;
    this.filePath = path.join(this.rootDir, slug(tenant), slug(user) + '.json');
    ensureDir(path.dirname(this.filePath));
    this.data = fs.existsSync(this.filePath) ? JSON.parse(fs.readFileSync(this.filePath, 'utf8')) : { scope: { tenant, user }, entries: {}, updatedAt: nowIso() };
    if (!this.data.entries) this.data.entries = {};
    this.ops = [];
  }

  save() {
    this.data.updatedAt = nowIso();
    writeJson(this.filePath, this.data);
  }

  writeEntry({ key, value, source, date }) {
    if (!key || typeof key !== 'string') throw new Error('MEMORY_KEY_REQUIRED: key must be a non-empty string.');
    if (typeof value !== 'string') throw new Error('MEMORY_VALUE_INVALID: value must be a string.');
    if (value.length > runtimeConfig.memory.maxEntryChars) throw new Error(`MEMORY_VALUE_TOO_LONG: max ${runtimeConfig.memory.maxEntryChars} chars, got ${value.length}.`);
    if (!source) throw new Error('MEMORY_SOURCE_REQUIRED: every memory entry needs a source (file, tool, or human).');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) throw new Error('MEMORY_DATE_REQUIRED: date must be YYYY-MM-DD.');
    if (containsCredential(key + ' ' + value + ' ' + source)) throw new Error('MEMORY_SECRET_BLOCKED: credential-looking content must never be stored in long-term memory.');
    const existing = this.data.entries[key];
    if (!existing && Object.keys(this.data.entries).length >= runtimeConfig.memory.maxEntriesPerScope) {
      throw new Error(`MEMORY_SCOPE_FULL: max ${runtimeConfig.memory.maxEntriesPerScope} entries for scope ${this.tenant}/${this.user}. Update existing keys instead of appending.`);
    }
    if (existing) {
      existing.value = value;
      existing.source = source;
      existing.date = date;
      existing.updatedAt = nowIso();
      existing.version = (existing.version || 1) + 1;
      this.save();
      const op = { op: 'update', key, version: existing.version, source, date };
      this.ops.push(op);
      return { entry: { ...existing }, operation: 'update' };
    }
    const entry = { key, value, source, date, createdAt: nowIso(), updatedAt: nowIso(), version: 1 };
    this.data.entries[key] = entry;
    this.save();
    const op = { op: 'insert', key, version: 1, source, date };
    this.ops.push(op);
    return { entry: { ...entry }, operation: 'insert' };
  }

  readEntry(key) {
    const e = this.data.entries[key];
    return e ? { ...e } : null;
  }

  listEntries() {
    return Object.values(this.data.entries).map((e) => ({ ...e }));
  }
}
