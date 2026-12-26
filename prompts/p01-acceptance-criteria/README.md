# P01 — Instruction & context design

**Bài tập:** Ghép nhiệm vụ, bối cảnh, ràng buộc và định dạng output thành một prompt kiểm được.
**Bài mẫu:** trích acceptance criteria ra JSON.
**Cần nộp:** link repo/tài liệu có prompt, kèm **5 output mẫu đúng schema**.

## Prompt
- `prompt.md`: template đầy đủ. Ba phần tách biệt bằng thẻ XML:
  - `<system>`: vai trò + 7 ràng buộc, mỗi ràng buộc kèm **lý do** trong ngoặc.
  - `<document>`: dữ liệu tài liệu requirement (đặt **trước** câu hỏi/instructions).
  - `<instructions>`: nhiệm vụ, JSON schema, quy ước phân loại `type`/`priority`, yêu cầu trình bày.
- Prompt được dùng theo nguyên tắc *long document first, question last*: tài liệu dài đứng trước, nhiệm vụ + format đứng sau.

## 5 input / 5 output mẫu
| Input | Output | Schema hợp lệ |
| --- | --- | --- |
| `docs/requirements/REQ-EW-101-testcase-import.md` | `outputs/sample-01.json` | xem `validation-report.json` |
| `docs/requirements/REQ-EW-102-evd-capture.md` | `outputs/sample-02.json` | 〃 |
| `docs/requirements/REQ-EW-103-evidence-export.md` | `outputs/sample-03.json` | 〃 |
| `docs/requirements/REQ-EW-104-glossary-translation.md` | `outputs/sample-04.json` | 〃 |
| `docs/requirements/REQ-EW-105-testcase-status.md` | `outputs/sample-05.json` | 〃 |

## Validator (`tools/run-p01.mjs` + `tools/lib/validators.mjs`)
Kiểm tra bằng zod (strict — không cho field lạ) + các luật nghiệp vụ:
1. Đúng schema: `requirement_id`, `title`, `acceptance_criteria[]`, `unknowns[]`; mỗi AC có đủ 6 field, `type`/`priority` đúng enum.
2. `id` liên tiếp `AC-01`, `AC-02`, ...; `acceptance_criteria` không rỗng.
3. `source_quote` dài 10–300 ký tự và **phải tồn tại nguyên văn** trong tài liệu gốc (sau khi chuẩn hoá khoảng trắng). Đây là chống hallucination: mọi tiêu chí phải truy được về câu chữ thật trong tài liệu.
4. `requirement_id` phải khớp mã có trong tài liệu (hoặc `REQ-UNKNOWN` nếu tài liệu không có mã).
5. Retry policy: nếu output sai schema, gửi lại **đúng 1 lần** kèm thông báo lỗi validator cụ thể, tối đa 2 attempts; ghi lại toàn bộ attempts trong `runs/` và `validation-report.json`.

## Cách chạy
```powershell
node tools/run-p01.mjs
```

## Kết quả chạy thật (2026-12-26)
- Model ghim: `deepseek/deepseek-v4.1-flash` (Command Code headless, flag `-m`).
- **5/5 output schema-valid (100%)**, 0 retry, mỗi tài liệu 1 attempt; tổng 81 acceptance criteria + 55 điểm `unknowns`.
- Báo cáo: `validation-report.json` · output: `outputs/sample-01..05.json` · log từng attempt: `runs/REQ-EW-10x.json`.
- Kết quả/minh chứng nằm trong `outputs/`, `runs/` và `validation-report.json` của thư mục này.
