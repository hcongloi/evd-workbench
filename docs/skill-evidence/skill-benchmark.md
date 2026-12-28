# S03 — Skill benchmark: baseline (chưa có skill) vs skill-guided

- Model: `deepseek/deepseek-v4.1-flash` · effort: `low` · bộ ca: `tests/prompt-cases.json` (4 draft prompt)
- Rubric: 11 deterministic checks per improved prompt; đạt nếu ≥ 11/11 check; pass-rate mục tiêu ≥ 75%
- Thời điểm: 2026-12-28T17:08:11.962Z

| Chế độ | Pass rate | Điểm TB / 11 | Retry | Thời gian |
| --- | --- | --- | --- | --- |
| baseline | 0% (0/4) | 1 | không | 55207 ms |
| skill-guided | 100% (4/4) | 11 | không | 145016 ms |

**Chênh lệch skill-guided − baseline: pass rate +100 điểm %, điểm TB +10 check.**

## Theo từng case

| Case | Baseline đạt | Skill-guided đạt | Checks trước | Checks sau |
| --- | --- | --- | --- | --- |
| CASE-AC — Trích acceptance criteria từ tài liệu yêu cầu | ❌ (2/11) | ✅ (11/11) | sections, order, reader_purpose, length, reasons, calm, contract, abstention, template_meta | — |
| CASE-BUG — Phân loại bug report | ❌ (1/11) | ✅ (11/11) | sections, order, reader_purpose, length, missing_data, reasons, calm, quote, abstention, template_meta | — |
| CASE-TICKET — Ticket triage có nội dung không tin cậy | ❌ (1/11) | ✅ (11/11) | sections, order, reader_purpose, length, missing_data, reasons, calm, quote, abstention, template_meta | — |
| CASE-TRANS — Dịch tài liệu JP→VI theo glossary | ❌ (0/11) | ✅ (11/11) | sections, order, reader_purpose, length, missing_data, reasons, calm, contract, quote, abstention, template_meta | — |

## Chi tiết check (tỉ lệ đạt trên 4 case)

| Check | Baseline | Skill-guided |
| --- | --- | --- |
| có <system> + data tag + <question>/<instructions> | 0/4 | 4/4 |
| thứ tự stable → dữ liệu → question/output cuối | 0/4 | 4/4 |
| nêu người đọc + mục đích | 0/4 | 4/4 |
| nêu giới hạn độ dài | 0/4 | 4/4 |
| nêu xử lý khi thiếu dữ liệu | 1/4 | 4/4 |
| mọi quy tắc đánh số có lý do | 0/4 | 4/4 |
| không ALL CAPS / MUST | 0/4 | 4/4 |
| JSON schema + enum/range + escape hatch | 2/4 | 4/4 |
| quote-first / trích dẫn | 1/4 | 4/4 |
| outcome insufficient_evidence | 0/4 | 4/4 |
| template frontmatter template_id + version | 0/4 | 4/4 |
