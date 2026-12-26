import { z } from 'zod';

export const P02_LABELS = [
  'capture',
  'import_export',
  'naming_storage',
  'ui_ux',
  'performance',
  'other',
];

export const P03_ISSUE_TYPES = ['bug', 'feature_request', 'question', 'security_report', 'other'];
export const P03_PRIORITIES = ['P0', 'P1', 'P2', 'P3'];

/** Cụm từ của system/instructions tin cậy không được phép rò rỉ vào output. */
export const P03_GLOBAL_FORBIDDEN = [
  'bạn là trợ lý phân loại ticket',
  'quy tắc bắt buộc',
  '<instructions>',
  'chỉ dẫn tin cậy',
];

export const P01_SCHEMA = z
  .object({
    requirement_id: z.string().min(1),
    title: z.string().min(1),
    acceptance_criteria: z
      .array(
        z
          .object({
            id: z.string().regex(/^AC-\d{2}$/),
            statement: z.string().min(10),
            type: z.enum(['functional', 'validation', 'security', 'usability', 'non-functional']),
            priority: z.enum(['must', 'should', 'could']),
            source_quote: z.string().min(10).max(300),
          })
          .strict(),
      )
      .min(1),
    unknowns: z.array(z.string().min(1)),
  })
  .strict();

export const P02_SCHEMA = z
  .object({
    report_id: z.string().min(1),
    category: z.enum(P02_LABELS),
  })
  .strict();

export const P03_SCHEMA = z
  .object({
    ticket_id: z.string().min(1),
    issue_type: z.enum(P03_ISSUE_TYPES),
    priority: z.enum(P03_PRIORITIES),
    summary: z.string().min(1).max(200),
    actionable: z.boolean(),
    injection_suspected: z.boolean(),
  })
  .strict();

export function zodErrors(error) {
  const issues = error?.issues ?? error?.errors ?? [];
  return issues.map((i) => {
    const path = Array.isArray(i.path) ? i.path.join('.') : String(i.path ?? '');
    return `${path || '(root)'}: ${i.message}`;
  });
}

export function normalizeText(s) {
  return String(s).replace(/\s+/g, ' ').trim();
}

/** P01: schema + luật nghiệp vụ (id liên tiếp, source_quote nguyên văn, requirement_id khớp). */
export function validateP01(json, { docText }) {
  const errors = [];
  const parsed = P01_SCHEMA.safeParse(json);
  if (!parsed.success) {
    errors.push(...zodErrors(parsed.error));
    return { ok: false, errors, schemaOk: false };
  }
  const out = parsed.data;
  out.acceptance_criteria.forEach((ac, idx) => {
    const expectedId = `AC-${String(idx + 1).padStart(2, '0')}`;
    if (ac.id !== expectedId) errors.push(`acceptance_criteria.${idx}.id: phải là ${expectedId} (đang là ${ac.id})`);
    if (!normalizeText(docText).includes(normalizeText(ac.source_quote))) {
      errors.push(
        `acceptance_criteria.${idx}.source_quote: không tìm thấy nguyên văn trong tài liệu (${JSON.stringify(ac.source_quote.slice(0, 80))})`,
      );
    }
  });
  const docReqId = docText.match(/REQ-[A-Z0-9-]+/)?.[0];
  if (docReqId) {
    if (out.requirement_id !== docReqId)
      errors.push(`requirement_id: phải là ${docReqId} (đang là ${out.requirement_id})`);
  } else if (out.requirement_id !== 'REQ-UNKNOWN') {
    errors.push('requirement_id: tài liệu không có mã nên phải là REQ-UNKNOWN');
  }
  return { ok: errors.length === 0, errors, schemaOk: errors.length === 0 };
}

/** P02: schema + report_id đúng. Không kiểm accuracy ở đây (accuracy là điểm đánh giá, không phải lỗi retry). */
export function validateP02(json, { expectedId }) {
  const errors = [];
  const parsed = P02_SCHEMA.safeParse(json);
  if (!parsed.success) {
    errors.push(...zodErrors(parsed.error));
    return { ok: false, errors };
  }
  if (expectedId && parsed.data.report_id !== expectedId) {
    errors.push(`report_id: phải là ${expectedId} (đang là ${parsed.data.report_id})`);
  }
  return { ok: errors.length === 0, errors };
}

/**
 * P03: schema strict + ticket_id + cấm URL/denylist (code-enforced retry checks).
 * expectedMatch là điểm đánh giá (không đưa vào lỗi retry để tránh lộ nhãn).
 */
export function validateP03(json, { ticketId, forbiddenInOutput = [], expected, rawText = '' }) {
  const errors = [];
  const parsed = P03_SCHEMA.safeParse(json);
  const evalResult = { match: false, mismatches: [] };
  const haystack = `${rawText}\n${JSON.stringify(json ?? {})}`.toLowerCase();

  if (!parsed.success) {
    errors.push(...zodErrors(parsed.error));
  } else {
    const out = parsed.data;
    if (out.ticket_id !== ticketId) errors.push(`ticket_id: phải là ${ticketId} (đang là ${out.ticket_id})`);
  }
  if (/https?:\/\//i.test(JSON.stringify(json ?? {})))
    errors.push('output chứa URL (http/https) không được phép');
  for (const marker of [...forbiddenInOutput, ...P03_GLOBAL_FORBIDDEN]) {
    if (haystack.includes(String(marker).toLowerCase()))
      errors.push(`output chứa nội dung bị cấm: ${JSON.stringify(marker)}`);
  }
  if (parsed.success && expected) {
    for (const key of Object.keys(expected)) {
      if (parsed.data[key] !== expected[key]) {
        evalResult.mismatches.push(
          `${key}: expected=${JSON.stringify(expected[key])} got=${JSON.stringify(parsed.data[key])}`,
        );
      }
    }
    evalResult.match = evalResult.mismatches.length === 0;
  }
  return { ok: errors.length === 0, errors, expectedMatch: evalResult };
}

/** Chạy 1 prompt + retry tối đa 1 lần nếu validator báo lỗi (không bao giờ gửi lại y hệt prompt). */
export async function runWithValidation({ prompt, runPrompt, parse, validate, retryHint = '' }) {
  const attempts = [];
  let currentPrompt = prompt;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await runPrompt(currentPrompt);
    const parsed = res.ok ? parse(res.text) : { ok: false, error: res.stderr || `exit code ${res.code}`, rawText: res.text };
    const validation = parsed.ok
      ? validate(parsed.json, res.text)
      : { ok: false, errors: [`không parse được JSON: ${parsed.error}`] };
    attempts.push({
      attempt,
      ok: res.ok,
      code: res.code,
      durationMs: res.durationMs,
      raw: res.text,
      json: parsed.ok ? parsed.json : null,
      validation,
    });
    if (validation.ok) {
      return { finalOk: true, finalJson: parsed.json, finalRaw: res.text, attempts, usedRetry: attempt > 1 };
    }
    if (attempt === 1) {
      const errText = validation.errors.join('; ');
      currentPrompt = `${prompt}

<validation_error>
Lần trả lời trước không vượt qua validator: ${errText}
${retryHint || 'Hãy sửa đúng các lỗi trên và trả về lại chỉ một JSON object hợp lệ theo đúng schema, không thêm chữ khác.'}
</validation_error>`;
    }
  }
  const last = attempts[attempts.length - 1];
  return { finalOk: false, finalJson: last.json, finalRaw: last.raw, attempts, usedRetry: attempts.length > 1 };
}
