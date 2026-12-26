# Agents & Skills của project

Tạo cho project EVD Workbench.

## Skill: `/prompt-improve`

- **Vị trí:** `.commandcode/skills/prompt-improve/`
- **Dùng khi:** bạn đưa một prompt (dán hoặc đường dẫn file) và muốn cải thiện, làm cứng, thêm schema/validator, few-shot, hoặc test chống injection.
- **Cách gọi:**
  - `/prompt-improve <prompt hoặc đường dẫn file>`
  - hoặc nói: "tối ưu prompt này giúp mình: ..." (skill tự gợi ý).
- **Kèm theo:**
  - `references/checklist.md` — checklist đầy đủ P01–P03 + evaluation gateway + 10 mục kiểm tra Prompting.
  - `assets/prompt-template.md` — template `<system>` / `<document>` / `<instructions>` + ví dụ `<example>`.
- Skill chạy quy trình: phân tích draft theo P01 → viết lại prompt theo template → thêm schema + validator (zod strict, escape hatch, retry ≤ 1) → few-shot + holdout nếu output chưa ổn định → ma trận tấn công direct/indirect + bảng controls prompt vs code → chạy đo thật nếu có tool, ghi evidence, báo cáo "not measured" nếu chưa chạy.

## Agent: `prompt-improver`

- **Vị trí:** `.commandcode/agents/prompt-improver.md`
- **Dùng khi:** muốn giao hẳn việc cải thiện prompt cho một subagent (tự đọc file, viết lại, tạo validator, chạy evaluate, lưu artifact).
- **Command Code tự delegate** khi yêu cầu khớp mô tả; hoặc yêu cầu trực tiếp: "dùng agent prompt-improver để tối ưu prompt X".
- Tools: đọc/ghi file, grep/glob, shell_command, web_fetch/web_search.

## Agent: `skill-updater`

- **Vị trí:** `.commandcode/agents/skill-updater.md`
- **Dùng khi:** cần tạo/cập nhật/review skill `SKILL.md` hoặc agent file, giữ đúng spec frontmatter (name trùng thư mục, description ≤ 1024 ký tự, SKILL.md < 500 dòng), ghi changelog và verify bằng `cmdc skills list --debug`.
- Ghi changelog vào `docs/skills-changelog.md` (xem file đó).

## Lưu ý vận hành

- `.commandcode/skills/` và `.commandcode/agents/` được commit cùng repo; `.commandcode/taste/` được ignore (hệ thống taste tự quản lý).
- Skill/agent được quét lại mỗi lượt — không cần restart Command Code.
- Muốn dùng skill toàn máy (mọi project) thì copy `prompt-improve` sang `~/.commandcode/skills/` (và bỏ bản project để tránh cảnh báo trùng tên), hoặc dùng `cmdc skills add <owner/repo>` sau khi push repo.
- Checklist P01–P03 được tóm tắt trong `references/checklist.md`.
