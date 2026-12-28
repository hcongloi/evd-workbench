# prompt-improve — lifecycle

- **Owner:** repo maintainers (`@hcongloi` on GitHub) — chịu trách nhiệm review, version và ngày ngừng dùng.
- **Version:** `2.0.0` (2026-12-28)
- **Status:** active
- **Scope:** project skill (`.commandcode/skills/prompt-improve/`)
- **Changelog:** [`docs/skills-changelog.md`](../../docs/skills-changelog.md)
- **Evidence / evaluations:** [`docs/skill-evidence/README.md`](../../docs/skill-evidence/README.md)
- **Review cadence:** mỗi 90 ngày (lần tới 2026-03-28) hoặc khi model/route hoặc Command Code skill spec thay đổi.
- **Ngày ngừng dùng / deprecation:** khi có skill thay thế hoặc skill format thay đổi — đánh dấu `deprecated` trong phiên bản mới, ghi ngày sunset dự kiến vào changelog, giữ 1 phiên bản để migrate rồi mới xóa.
- **Distribution:** commit cùng repo; cài cho project khác bằng `cmdc skills add <owner/repo>` (hoặc copy thư mục khi được phép). Không publish / không gọi mạng từ runtime.

## Cấu trúc
- `SKILL.md` — frontmatter trigger + workflow ngắn gọn (đọc đầu tiên).
- `references/` — checklist, permissions, script review (chỉ đọc khi cần).
- `assets/` — prompt template v2.
- `scripts/` — script cố định: validate-prompt, render-prompt, trigger-eval, benchmark.
- `tests/` — trigger cases (>=20), benchmark cases, fixtures.
