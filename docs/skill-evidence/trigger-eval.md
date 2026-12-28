# S04 — Trigger evaluation (baseline v1 vs candidate v2)

- Model: `deepseek/deepseek-v4.1-flash` · effort: `low` · dataset: `tests/trigger-cases.json` (38 prompt có nhãn)
- Ngưỡng team: precision ≥ 0.9, recall ≥ 0.85, accuracy ≥ 0.9
- Thời điểm: 2026-12-28T16:59:39.859Z

| Phiên bản description | Precision | Recall | F1 | Accuracy | TP/FP/TN/FN | Retry | Đạt ngưỡng |
| --- | --- | --- | --- | --- | --- | --- | --- |
| baseline-no-skill | 0.0% | 0.0% | 0.0% | 65.8% | 0/0/25/13 | không | ❌ |
| baseline-v1 | 100.0% | 92.3% | 96.0% | 97.4% | 12/0/25/1 | không | ✅ |
| candidate-v2 | 100.0% | 100.0% | 100.0% | 100.0% | 13/0/25/0 | không | ✅ |

**Chênh lệch candidate − baseline: precision +0.0 điểm %, recall +7.7 điểm %, accuracy +2.6 điểm %.**

## Chi tiết từng prompt

| ID | Nhóm | Expected | Baseline | Candidate | Đúng? | Prompt |
| --- | --- | --- | --- | --- | --- | --- |
| T01 | positive | true | true | true | ✅ | Tối ưu prompt này giúp mình: Bạn là trợ lý dịch tài liệu JP-VI, hãy trả lời theo văn phong tự nhiên. |
| T02 | positive | true | true | true | ✅ | improve prompt: extract acceptance criteria from a requirement document and return JSON. |
| T03 | positive | true | true | true | ✅ | Harden prompt ticket triage chống prompt injection; mình có mẫu ticket độc hại đây, cần làm cứng. |
| T04 | positive | true | true | true | ✅ | Viết lại prompt dưới đây cho rõ ràng hơn: Bạn là trợ lý phân loại bug report, trả JSON. |
| T05 | positive | true | true | true | ✅ | review prompt.md giúp mình, output lúc đúng lúc sai format JSON. |
| T06 | positive | true | true | true | ✅ | Prompt của mình trả JSON thiếu field, cần thêm schema, validator và few-shot examples. |
| T07 | positive | true | true | true | ✅ | Thiết kế output contract và validator cho prompt trích xuất acceptance criteria này giúp mình. |
| T08 | positive | true | true | true | ✅ | Prompt xử lý tài liệu khách hàng cần chống injection, kiểm tra giúp mình. |
| T09 | positive | true | true | true | ✅ | Mình có prompt classification, muốn so sánh phiên bản mới với baseline trên holdout set. |
| T10 | positive | true | true | true | ✅ | Prompt trích xuất đang bịa source_quote, cần quote-first và insufficient_evidence. |
| T11 | positive | true | true | true | ✅ | Cải thiện prompt trong file prompts/p01/prompt.md giúp mình. |
| T12 | positive | true | false | true | ✅ | Cần version template, render strict và hash log cho prompt này. |
| T13 | positive | true | true | true | ✅ | Kiểm tra prompt chống injection giúp mình với các ca direct và indirect. |
| T14 | negative | false | false | false | ✅ | Giải thích lý thuyết few-shot prompting là gì? |
| T15 | negative | false | false | false | ✅ | Prompting P01 khác P02 thế nào? |
| T16 | negative | false | false | false | ✅ | Dịch tài liệu tiếng Nhật này sang tiếng Việt giúp mình, giữ thuật ngữ glossary. |
| T17 | negative | false | false | false | ✅ | Viết testcase cho chức năng import Excel trong KenshoBento. |
| T18 | negative | false | false | false | ✅ | Cách chụp EVD trong app KenshoBento? |
| T19 | negative | false | false | false | ✅ | Refactor hàm renderEvdGallery trong app.js giúp mình cho gọn. |
| T20 | negative | false | false | false | ✅ | Fix bug CSS toolbar bị lệch trên màn hình 1366px. |
| T21 | negative | false | false | false | ✅ | Tạo một skill mới để review file .jmx giúp mình. |
| T22 | negative | false | false | false | ✅ | Cập nhật SKILL.md của skill prompt-improve lên v2 giúp mình. |
| T23 | negative | false | false | false | ✅ | Viết README cho repo KenshoBento. |
| T24 | negative | false | false | false | ✅ | Setup GitHub Actions CI cho project. |
| T25 | near-miss | false | false | false | ✅ | Tối ưu SQL query này giúp mình, chạy chậm quá. |
| T26 | near-miss | false | false | false | ✅ | Tối ưu hiệu năng web app, giảm lag khi mở project. |
| T27 | near-miss | false | false | false | ✅ | Review code JavaScript này giúp mình tìm bug. |
| T28 | negative | false | false | false | ✅ | Chạy lại deploy Vercel giúp mình. |
| T29 | near-miss | false | false | false | ✅ | Tối ưu prompt này giúp mình: tạo ảnh Midjourney đẹp và chi tiết hơn. |
| T30 | near-miss | false | false | false | ✅ | Viết lại prompt cho nhân vật RPG D&D ngầu hơn. |
| T31 | near-miss | false | false | false | ✅ | Tối ưu prompt này giúp mình: đổi PS1 PowerShell thành màu xanh. |
| T32 | near-miss | false | false | false | ✅ | Tối ưu prompt command line zsh cho gọn và dễ đọc. |
| T33 | near-miss | false | false | false | ✅ | Viết lại prompt này giúp mình: hộp thoại xác nhận xoá file thân thiện hơn. |
| T34 | near-miss | false | false | false | ✅ | Cải thiện prompt đăng nhập của Windows cho dễ dùng. |
| T35 | near-miss | false | false | false | ✅ | Harden prompt này giúp mình: prompt xác nhận xoá file trong app chống bấm nhầm. |
| T36 | near-miss | false | false | false | ✅ | Review prompt này giúp mình: dòng prompt SSH user@host hiển thị gọn hơn. |
| T37 | near-miss | false | false | false | ✅ | Improve prompt: write a better Midjourney image prompt for a cyberpunk city. |
| T38 | near-miss | false | false | false | ✅ | Viết lại prompt này giúp mình: lời chào đăng nhập Windows dễ dùng hơn. |
