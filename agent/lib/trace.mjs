import fs from 'node:fs';
import path from 'node:path';
import { ensureDir, slug, nowIso } from './util.mjs';

export function createTrace({ traceDir, traceId, runId, taskId, meta = {} }) {
  ensureDir(traceDir);
  const fileName = `${slug(traceId)}.jsonl`;
  const filePath = path.join(traceDir, fileName);
  // truncate if existing trace with same id is reused in demos
  fs.writeFileSync(filePath, '');
  const events = [];
  const emit = (type, data = {}) => {
    const ev = { ts: nowIso(), traceId, runId: runId || null, taskId: taskId || null, type, ...data };
    events.push(ev);
    fs.appendFileSync(filePath, JSON.stringify(ev) + '\n');
    return ev;
  };
  emit('run_start', { meta });
  return { traceId, runId, filePath, fileName, events, emit };
}
