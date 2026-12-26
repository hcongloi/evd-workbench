# Skills / Agents changelog

## 2026-12-26 15:40 +07:00
- Tạo mới skill `prompt-improve` (`.commandcode/skills/prompt-improve/`): v1.0.0
  - Thêm `SKILL.md`, `references/checklist.md`, `assets/prompt-template.md`.
  - Mục đích: cải thiện prompt theo checklist P01–P03 (XML separation, schema + validator, few-shot + holdout, injection matrix + code-enforced controls).
- Tạo mới agent `prompt-improver` (`.commandcode/agents/prompt-improver.md`) — v1.0.0.
- Tạo mới agent `skill-updater` (`.commandcode/agents/skill-updater.md`) — v1.0.0.
- Thêm tài liệu hướng dẫn `docs/agents-and-skills.md`.
- Bỏ `.commandcode/` khỏi `.gitignore`; chỉ ignore `.commandcode/taste/` để commit skill/agent cùng repo.
