# P01 — Instruction & context design

**Bài tập:** Ghép nhiệm vụ, bối cảnh, ràng buộc và định dạng output thành một prompt kiểm được.
**Bài mẫu:** trích acceptance criteria ra JSON.
**Cần nộp:** link repo/tài liệu có prompt, kèm **5 output mẫu đúng schema**.

## Prompt v2 (`prompt.md`) — template có version
- Frontmatter: `template_id: p01-acceptance-criteria`, `version: 2.0.0`, `route: P01`. Bản cũ lưu ở `versions/v1.0.0.md`.
- Thứ tự stable → variable, dữ liệu dài trước, câu hỏi/format cuối:
  1. `<system>`: vai trò + **người đọc / mục đích / độ dài / xử lý khi thiếu dữ liệu** + 8 quy tắc, mỗi quy tắc có `(Lý do: …)`, giọng bình tĩnh (không ALL CAPS/MUST).
  2. `<instructions>`: nhiệm vụ ổn định (không chứa dữ liệu biến đổi).
  3. `<document>`: dữ liệu tài liệu requirement (dài, biến đổi, đã escape XML khi render).
  4. `<question>`: output contract JSON cuối cùng — schema, enum `type`/`priority`, quy tắc, `status: ok | insufficient_evidence`, `source_quote` nguyên văn.
- Render nghiêm ngặt: `tools/lib/prompt-template.mjs` (thiếu biến `{{DOCUMENT}}` → lỗi, biến người dùng được escape `& < >`, log `template_id`/`version`/`sha256` mỗi call).

## 5 input / 5 output mẫu + probe abstention
| Input | Output | Schema/status hợp lệ |
| --- | --- | --- |
| `docs/requirements/REQ-EW-101-testcase-import.md` | `outputs/sample-01.json` | xem `validation-report.json` |
| `docs/requirements/REQ-EW-102-evd-capture.md` | `outputs/sample-02.json` | 〃 |
| `docs/requirements/REQ-EW-103-evidence-export.md` | `outputs/sample-03.json` | 〃 |
| `docs/requirements/REQ-EW-104-glossary-translation.md` | `outputs/sample-04.json` | 〃 |
| `docs/requirements/REQ-EW-105-testcase-status.md` | `outputs/sample-05.json` | 〃 |
| `docs/requirements/REQ-EW-106-insufficient.md` (probe) | `outputs/abstention-probe.json` | `status=insufficient_evidence`, `acceptance_criteria=[]` |

## Validator (`tools/run-p01.mjs` + `tools/lib/validators.mjs`)
Kiểm tra bằng zod (strict — không cho field lạ) + luật nghiệp vụ:
1. Đúng schema: `status`, `requirement_id`, `title` ≤80, `acceptance_criteria[]` (mỗi AC có `id`, `statement` ≤240, `type`, `priority: required|recommended|optional`, `source_quote` 10–300), `unknowns[]` ≤240.
2. `id` liên tiếp `AC-01`, `AC-02`, ...; `status=ok` cần ≥1 AC; `status=insufficient_evidence` cần `acceptance_criteria=[]` và `unknowns` có lý do.
3. `source_quote` phải tồn tại nguyên văn trong tài liệu gốc (chấp nhận cả text đã escape XML mà model thực sự thấy).
4. `requirement_id` khớp mã trong tài liệu (hoặc `REQ-UNKNOWN`).
5. Retry tối đa 1 lần kèm đúng lỗi validator (tối đa 2 attempts); log từng attempt ở `runs/`.

## Cách chạy
```powershell
node tools/run-p01.mjs
```

## Kết quả chạy thật v2 (2026-12-28)
- Model `deepseek/deepseek-v4.1-flash` · effort `low` (chọn từ effort sweep — `docs/dod-p/effort-sweep.md`).
- **6/6 schema-valid + status đúng (100%)**, 0 retry: 5 mẫu chính cho **71 acceptance criteria + 34 unknowns**; probe `REQ-EW-106` trả `insufficient_evidence` (0 AC, 3 unknowns).
- **Abstention rate: 1/6 (16.7%)** đo cạnh schema-valid rate; probe OK.
- Báo cáo: `validation-report.json` · output `outputs/sample-01..05.json` + `outputs/abstention-probe.json` · log `runs/REQ-EW-10x.json` (có template id/version/sha256 + effort).
