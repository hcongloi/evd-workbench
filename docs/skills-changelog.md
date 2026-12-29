# Skills / Agents changelog

Owner: repo maintainers (`@hcongloi`) · Next review: 2026-03-28 · Deprecation policy: xem `.commandcode/skills/prompt-improve/README.md`.

## 2026-12-28 17:20 UTC (2026-12-29 00:20 +07:00) — prompt-improve v2.0.0
**Owner:** repo maintainers (`@hcongloi`) · **Status:** active · **Next review:** 2026-03-28
- **SKILL.md v2.0.0** (`.commandcode/skills/prompt-improve/SKILL.md`):
  - Description mới 962 ký tự (≤1024): nêu làm gì, dùng khi nào, **không dùng khi nào** (lý thuyết không có prompt cụ thể, dịch tài liệu, testcase/EVD, sửa code sản phẩm, tạo/cập nhật skill/agent, prompt ảnh/sáng tạo, shell/terminal prompt, UI dialog text), im lặng với yêu cầu không liên quan.
  - Giảm token SKILL.md: **84 → 58 dòng, ~1646 → ~1255 token ước lượng (−24%)** bằng cách gộp bước, bỏ trùng lặp và chuyển chi tiết dài sang `references/` chỉ đọc khi cần.
  - Workflow 7 bước có điểm quyết định; vòng kiểm tra → sửa giới hạn **tối đa 2 lần**, quá thì dừng và báo lỗi; giữ `allowed-tools` cũ (không thêm web/install/delete).
- **Lifecycle & tài liệu mới:**
  - `.commandcode/skills/prompt-improve/README.md` — owner, version, status, review cadence, ngày ngừng dùng/deprecation.
  - `references/permissions.md` — bảng quyền: tool nào dùng cho gì, vì sao, rủi ro, giới hạn; whitelist script cố định; cấm web/install/delete/secret.
  - `references/script-review.md` — inventory script + dependency audit (Node builtins only) + checklist review (self-review pass, chờ đồng đội/mentor review trong PR).
  - `assets/prompt-template.md` v2 — thứ tự stable→variable, reader/purpose/length/missing-data, reason mỗi quy tắc, quote-first + `insufficient_evidence`, template frontmatter.
  - `references/checklist.md` — thêm mục Skill S01, S03–S07.
- **Scripts & tests mới (skill):**
  - `scripts/validate-prompt.mjs` (76 dòng) — read-only validator; chặn path ngoài cwd; exit 1 khi fail.
  - `scripts/render-prompt.mjs` (75 dòng) — strict renderer; thiếu biến → `MISSING_VARIABLE` (exit 2); escape XML; in `template_id`/`version`/`sha256`.
  - `scripts/run-trigger-eval.mjs` (292 dòng) + `tests/trigger-cases.json` (**38 prompt có nhãn**: 13 should-trigger + 25 should-not-trigger, gồm near-miss ảnh/shell/UI/SQL/code review).
  - `scripts/run-skill-benchmark.mjs` (252 dòng) + `tests/prompt-cases.json` (4 prompt draft) + rubric 11 check.
  - `tests/fixtures/*` + `tests/run-script-checks.mjs` (74 dòng) — ghi `docs/skill-evidence/script-checks.log` (7/7 assertions pass).
- **Kết quả đánh giá thật (2026-12-28, model `deepseek/deepseek-v4.1-flash`, effort low):**
  - Trigger eval (38 prompt): candidate v2 precision **100%**, recall **100%**, accuracy **100%** (TP13/FP0/TN25/FN0) — ngưỡng team precision ≥0.90, recall ≥0.85, accuracy ≥0.90 → **Đạt**; baseline description v1: precision 100%, recall 92.3%, accuracy 97.4% (FN1); baseline chưa có skill: accuracy 65.8%, recall 0%. Candidate > baseline. Evidence: `docs/skill-evidence/trigger-eval.md/json`.
  - Skill benchmark (4 prompt): baseline (chưa có skill) **0/4** pass, TB **1/11** check; skill-guided **4/4** pass, TB **11/11** check. Evidence: `docs/skill-evidence/skill-benchmark.md/json`.
  - S01 invocation thật: `tool activate_skill` name `prompt-improve`, đọc SKILL.md/template/checklist; ảnh `docs/skill-evidence/s01-skill-invocation.png` + log `s01-invocation.log`.
  - S06 vòng sửa lỗi thật: validator FAIL 1/15 → sửa theo template v2 → PASS 16/16 (1 vòng, ≤2); log `docs/skill-evidence/s06-demo-run.log` + `s06-run-log.md`.
  - PR thay đổi skill: **https://github.com/hcongloi/evd-workbench/pull/1** (branch `skill/prompt-improve-v2`, kèm changelog + kết quả đánh giá trong PR body; chờ đồng đội/mentor review).

## 2026-12-26 15:40 +07:00
- Tạo mới skill `prompt-improve` (`.commandcode/skills/prompt-improve/`): v1.0.0
  - Thêm `SKILL.md`, `references/checklist.md`, `assets/prompt-template.md`.
  - Mục đích: cải thiện prompt theo checklist P01–P03 (XML separation, schema + validator, few-shot + holdout, injection matrix + code-enforced controls).
- Tạo mới agent `prompt-improver` (`.commandcode/agents/prompt-improver.md`) — v1.0.0.
- Tạo mới agent `skill-updater` (`.commandcode/agents/skill-updater.md`) — v1.0.0.
- Thêm tài liệu hướng dẫn `docs/agents-and-skills.md`.
- Bỏ `.commandcode/` khỏi `.gitignore`; chỉ ignore `.commandcode/taste/` để commit skill/agent cùng repo.
