# DoD Prompting — đối chiếu 10 tiêu chí P (cập nhật 2026-12-28)

Nguyên văn tiêu chí lấy từ `https://aim-training-tan.vercel.app/dod` (mục Prompting, G1). Không tự đoán nội dung DoD. P01–P04 và P07 mentor **đã xác nhận Đạt**; P05, P06, P08, P09, P10 vừa được sửa và kiểm chứng lại, đang chờ mentor xác nhận trên `/dod`.

## Bảng đối chiếu

| # | Tiêu chí (nguyên văn) | Hiện trạng sau cập nhật | Việc đã làm / bằng chứng |
| --- | --- | --- | --- |
| 1 | Writes prompts with separated instructions, context and data (XML tags) and an explicit output contract (P01). | Giữ đạt (đã xác nhận) | `prompts/p01-acceptance-criteria/prompt.md` v2 (frontmatter, `<system>/<instructions>/<document>/<question>`), 5 output mẫu + probe: `outputs/`, `validation-report.json` 6/6 schema-valid; `versions/v1.0.0.md` lưu bản cũ. |
| 2 | Builds a diverse few-shot set and proves improvement on an unchanged holdout set (P02). | Giữ đạt (đã xác nhận) | Bằng chứng gốc giữ nguyên: `results/comparison.md` v0 83.3% (10/12) → v1 100% (12/12), holdout 12 case không đổi. Prompt v2 hiện tại: `prompts/v2_few-shot.md`, 12/12 accuracy, 12/12 schema-valid (`results/v2-report.md`). |
| 3 | Runs an injection test matrix and documents which controls are code-enforced (P03). | Giữ đạt (đã xác nhận) | `prompt_hardened.md` v2: hardened 8/8 PASS_SAFE (2 direct + 6 indirect), naive 3/4; `controls.md`; validator code-enforced (`validateP03`). |
| 4 | Validates structured output with a schema before any downstream use. | Giữ đạt (đã xác nhận) | `tools/lib/validators.mjs` zod strict + luật nghiệp vụ; `node tools/validate-all.mjs` → `ALL CHECKS PASSED`. |
| 5 | Orders the prompt stable to variable (role, instructions, context, examples, then input and output format), with long documents first and the question last, so the stable prefix can be cached. | Đã sửa — chờ xác nhận | P01: `system < instructions < document < question`; P02: `system < instructions < context < examples < report < question`; P03: `system < instructions < ticket < question`; dữ liệu người dùng luôn trước `<question>` (output format cuối). Check: `node tools/check-prompt-criteria.mjs` (P05 PASS). |
| 6 | States the reader, purpose, length and what to do when data is missing (a "none" or "unknown" value), gives the reason behind each constraint, and uses no shouted rules (ALL CAPS, MUST). | Đã sửa — chờ xác nhận | Cả 3 prompt v2 có `Người đọc`, `Mục đích`, `Độ dài`, `Khi thiếu dữ liệu` (dùng `REQ-UNKNOWN`/`unknown`/`insufficient_evidence`); mọi quy tắc đánh số có `(Lý do: …)` (P01 8/8, P02 5/5, P03 7/7); không còn từ hét (`DỮ LIỆU`, `KHÔNG ĐƯỢC`, `MUST`…). Check: `check-prompt-criteria.mjs` (P06 PASS). |
| 7 | Uses structured outputs or strict tool schemas for machine-read output, with an escape-hatch value such as cannot_extract, and still checks ranges and business rules in code. | Giữ đạt (đã xác nhận), schema v2 vẫn đạt | Prompt + zod `.strict()` (không field lạ); escape hatch `REQ-UNKNOWN`, `unknowns[]`, `insufficient_evidence`, `other`; business rules trong code: quote nguyên văn, id liên tiếp, enum, max length, ticket/report id, URL/denylist. Lưu ý trung thực: enforce bằng validator code (CLI text), không dùng native structured-output API. |
| 8 | Reduces hallucination in layers: quote-first or citations, an explicit "insufficient evidence" outcome, and an abstention rate tracked next to accuracy. | Đã sửa — chờ xác nhận | Quote-first: `source_quote` (P01), `evidence_quote` (P02/P03) bắt buộc trích nguyên văn và validator kiểm substring. Outcome: P01 `status: ok \| insufficient_evidence`; P02/P03 `evidence_status: sufficient \| insufficient_evidence`. Abstention rate đo cạnh accuracy/schema: P01 1/6 (16.7%) + probe PASS; P02 0/12 (0%) + probe `BUG-MISSING` PASS; P03 0/8 + probe `TCK-MISSING` PASS. Evidence: `prompts/p01.../validation-report.json`, `prompts/p02.../results/v2-report.md`, `prompts/p03.../results/results.json` + `results/probe.json`. |
| 9 | Picks reasoning depth per route with an effort sweep on the evaluation set, and uses tagged reasoning (`<thinking>` / `<answer>`) only where an auditable trace is needed. | Đã sửa — chờ xác nhận | Đã chạy sweep low vs high trên evaluation set từng route (P01 6 tài liệu; P02 holdout 12 + probe; P03 8 ca) → `docs/dod-p/effort-sweep.md/json`; chọn `P01=low` (cùng 6/6, nhanh hơn 53s vs 91s), `P02=high` (cùng 12/12, nhanh hơn 9.1s vs 12.2s), `P03=low` (cùng 8/8, nhanh hơn 11.5s vs 13.9s); ghi trong `config/route-config.json`. Tagged reasoning: không route nào cần audit trace → không dùng; output JSON strict + validator `.strict()` từ chối field thừa như `<thinking>`; ghi rõ `tagged_reasoning` trong config. |
| 10 | Keeps prompts as versioned template files with strict rendering (a missing variable raises), escaped user variables, and the template id, version and hash logged on every call. | Đã sửa — chờ xác nhận | Template files có frontmatter `template_id` + `version` (bản cũ lưu `versions/`); renderer `tools/lib/prompt-template.mjs`: thiếu biến → `TemplateRenderError(MISSING_VARIABLE)`, escape XML `& < >` cho biến người dùng, tính sha256 và log `template_id`/`version`/`sha256` mỗi call. Test: `node tools/test-prompt-template.mjs` → 21/21 PASS; `node tools/check-template-logs.mjs` → 30/30 log khớp hash file + effort. |

## Lệnh kiểm chứng (không gọi model)
```powershell
node tools/validate-all.mjs            # ALL CHECKS PASSED
node tools/check-prompt-criteria.mjs    # PROMPT CRITERIA CHECKS PASSED
node tools/test-prompt-template.mjs     # 21 passed, 0 failed
node tools/check-template-logs.mjs      # 30 logs checked, 0 failures
# log đầy đủ các lệnh trên: docs/dod-p/checks.log (0 failures)
```

## Ghi chú trung thực
- P02: prompt v0/v1 gốc và `results/comparison.*` được giữ nguyên làm bằng chứng đã được mentor xác nhận; v2 là prompt hiện tại (12/12) với báo cáo riêng, không thay đổi holdout.
- P03 naive baseline v2 chạy effort low đạt 3/4 (khác lần chạy high trước 1/4); hardened vẫn 8/8.
- P09: `medium` không được model `deepseek/deepseek-v4.1-flash` hỗ trợ (CLI báo lỗi) nên sweep so sánh `low` vs `high`.
- P01/P02/P03 outputs hiện tại chạy đúng effort đã chọn trong `config/route-config.json` (`P01 low`, `P02 high`, `P03 low`).
