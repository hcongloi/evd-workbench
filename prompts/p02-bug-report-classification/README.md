# P02 — Few-shot examples

**Bài tập:** Dùng ví dụ để output ổn định.
**Bài mẫu:** phân loại bug report.
**Cần nộp:** link prompt có ví dụ, **tập holdout** và **bảng so sánh ít nhất hai phiên bản**.

## Bằng chứng gốc P02 (giữ nguyên, mentor đã xác nhận)
| Version | File | Mô tả |
| --- | --- | --- |
| **v0** (baseline) | `prompts/v0_zero-shot.md` | Zero-shot: chỉ nêu tên 6 nhóm, chưa có định nghĩa và ví dụ. |
| **v1** (few-shot) | `prompts/v1_few-shot.md` | Có định nghĩa nhóm + quy tắc root cause + **5 ví dụ đa dạng** trong `<example>` (tách khỏi instructions). |

| Version | Accuracy | Đúng | Schema-valid | Retry |
| --- | --- | --- | --- | --- |
| v0 zero-shot baseline | 83.3% | 10/12 | 12/12 | 0 |
| v1 few-shot (5 ví dụ) | 100.0% | 12/12 | 12/12 | 0 |

- Holdout cố định `holdout/holdout.json`: **12 bug report**, gold gán thủ công, phủ 6 nhóm; không đổi.
- Chênh lệch v1 − v0: **+2 case / +16.7 điểm % accuracy**; chi tiết: `results/comparison.md/json`, `outputs/v0.json`, `outputs/v1.json`, `runs/v0`, `runs/v1` (bằng chứng gốc, không chỉnh sửa).

## Prompt hiện tại v2 (`prompts/v2_few-shot.md`) — bổ sung P05/P06/P08/P10
- Frontmatter `template_id: p02-bug-report-classification`, `version: 2.0.0`, `route: P02`.
- Thứ tự stable → variable: `<system>` (reader/purpose/length/missing-data + quy tắc có lý do, không ALL CAPS/MUST) → `<instructions>` → `<context>` (định nghĩa 6 nhóm) → `<examples>` (5 ví dụ, mỗi output có `evidence_quote` + `evidence_status`) → `<report id>` (untagged data đã escape) → `<question>` (schema output cuối).
- Thêm chống hallucination: `evidence_quote` phải là trích nguyên văn từ `<report>` (validator kiểm substring); outcome `evidence_status: sufficient | insufficient_evidence`; report thiếu thông tin → `category: other`.
- Template render strict + hash log: `tools/lib/prompt-template.mjs`; log `runs/v2/*.json` có template id/version/sha256 + effort.

## Kết quả chạy thật v2 (2026-12-28)
- Model `deepseek/deepseek-v4.1-flash` · effort `high` (chọn từ effort sweep).
- Holdout 12 case: **accuracy 12/12 (100%)**, **schema-valid 12/12 (100%)**, **abstention 0/12**, 0 retry.
- Abstention probe (`BUG-MISSING` — report thiếu thông tin): `insufficient_evidence`/`other` → **PASS**.
- Báo cáo: `results/v2-report.md` + `results/v2-report.json`; outputs `outputs/v2.json`, `outputs/abstention-probe-v2.json`; log `runs/v2/BUG-001..012.json`.
- Đối chiếu bằng chứng gốc: v2 12/12 vs v0 đóng băng 10/12 (+2 case) trên cùng holdout; phép so sánh có kiểm soát v0 → v1 vẫn giữ ở `results/comparison.md`.

## Cách chạy
```powershell
node tools/run-p02.mjs
```
