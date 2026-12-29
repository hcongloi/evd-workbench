import { spawn } from 'node:child_process';

export const MODEL = 'deepseek/deepseek-v4.1-flash';
export const CMDC = process.env.CMDC_BIN || 'cmdc.cmd';

/** Chạy một prompt qua Command Code headless (stdin), trả về text cuối cùng. */
export async function runPrompt(prompt, { model = MODEL, effort, timeoutMs = 240000 } = {}) {
  const started = Date.now();
  const args = ['-p', '--skip-onboarding', '-m', model];
  if (effort) args.push('--effort', effort);
  return await new Promise((resolve) => {
    const child = spawn(CMDC, args, {
      shell: true,
      cwd: process.cwd(),
      windowsHide: true,
    });
    const outChunks = [];
    const errChunks = [];
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      finish({ ok: false, code: -1, text: '', stderr: 'timeout', durationMs: Date.now() - started });
    }, timeoutMs);
    child.stdout.on('data', (d) => outChunks.push(d));
    child.stderr.on('data', (d) => errChunks.push(d));
    child.on('error', (e) =>
      finish({ ok: false, code: -1, text: '', stderr: String(e), durationMs: Date.now() - started }),
    );
    child.on('close', (code) => {
      finish({
        ok: code === 0,
        code,
        text: Buffer.concat(outChunks).toString('utf8').trim(),
        stderr: Buffer.concat(errChunks).toString('utf8').trim(),
        durationMs: Date.now() - started,
      });
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

/** Chạy có giới hạn song song, giữ nguyên thứ tự kết quả. */
export async function mapPool(items, worker, concurrency = 2) {
  const results = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

/** Bỏ ANSI escape + thử lấy JSON object đầu tiên trong text trả về. */
export function extractJson(text) {
  let raw = String(text ?? '')
    .replace(/\u001b\[[0-9;]*[A-Za-z]/g, '')
    .replace(/^\uFEFF/, '')
    .trim();
  // bỏ code fence nếu model lỡ thêm
  const fence = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) raw = fence[1].trim();
  const candidates = [raw];
  const first = raw.indexOf('{');
  const last = raw.lastIndexOf('}');
  if (first >= 0 && last > first) candidates.push(raw.slice(first, last + 1));
  let lastErr = '';
  for (const c of candidates) {
    try {
      return { ok: true, json: JSON.parse(c), rawText: text, source: c === raw ? 'full' : 'sliced' };
    } catch (e) {
      lastErr = String(e.message || e);
    }
  }
  return { ok: false, error: lastErr || 'no JSON object found', rawText: text };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
