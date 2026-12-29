# Permissions — prompt-improve

Nguyên tắc: chỉ dùng công cụ khai báo trong `allowed-tools` của `SKILL.md`; không gọi mạng, không cài package, không xoá file, không đọc `.env`/secret. Các bước dễ hỏng hoặc cần kết quả cố định chạy bằng script cố định, không để agent tự ứng biến.

| Quyền / tool | Dùng để làm gì | Vì sao cần | Rủi ro | Giới hạn bắt buộc |
| --- | --- | --- | --- | --- |
| `read_file`, `read_directory`, `grep`, `glob` | Đọc prompt draft, SKILL.md, references, tests, evidence | Phân tích trước khi sửa; không đoán nội dung | Thấp | Chỉ đọc file trong workspace; không đọc `.env`, token, khoá bí mật; không dùng cho ngoài project |
| `write_file`, `edit_file` | Ghi prompt đã cải thiện, validator/test, evidence vào `--out` hoặc đường dẫn user chỉ định | Cần lưu sản phẩm để review/version | Trung bình | Chỉ ghi trong workspace; không ghi đè file gốc khi chưa hiện diff/xác nhận; không sửa `.commandcode/taste/` |
| `shell_command` | Chạy script cố định: `node .commandcode/skills/prompt-improve/scripts/validate-prompt.mjs <file>`, `render-prompt.mjs <template> <vars>`, và eval script khi có `--run` | Kiểm tra cấu trúc/render strict/hash và đo eval một cách tái lập được | Trung bình | Whitelist đúng các script trong skill/project tools; luôn `--timeout`; không `npm install`, không `git push`, không lệnh xoá/`rm`/`Remove-Item`, không curl/web; eval script phải có `--run` + `ALLOW_MODEL_CALLS=1` và log model/effort |
| Không dùng: `web_fetch`, `web_search` | — | Skill không cần mạng để cải thiện prompt | Cao | Bị cấm trong skill này |

## Script cố định (deterministic)
- `scripts/validate-prompt.mjs <file> [--json]` — chỉ đọc; kiểm tra XML sections, thứ tự stable→variable, reader/purpose/length/missing-data, reason mỗi quy tắc, không ALL CAPS/MUST, quote-first, insufficient evidence; exit 1 nếu fail; từ chối đường dẫn ngoài thư mục hiện tại.
- `scripts/render-prompt.mjs <template> <vars.json> [--json]` — chỉ đọc; thiếu biến → lỗi `MISSING_VARIABLE` (exit 2); escape XML cho biến người dùng; in template id/version/sha256; không ghi file.
- `scripts/run-trigger-eval.mjs --run` — đo precision/recall trigger baseline vs candidate trên `tests/trigger-cases.json`; log raw + kết quả vào `docs/skill-evidence/`.
- `scripts/run-skill-benchmark.mjs --run` — đo trước/sau khi có skill trên `tests/prompt-cases.json`; score deterministic theo rubric; log kết quả.

## Diff / review
- Mọi thay đổi skill đi qua branch + PR (kết quả đánh giá + changelog), người phụ trách review rồi merge; xem `docs/skills-changelog.md` và `docs/skill-evidence/README.md`.
