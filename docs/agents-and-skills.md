# Agents & Skills của project

Tạo cho project EVD Workbench (KenshoBento).

## Skill: `/prompt-improve` (v2.0.0)

- **Vị trí:** `.commandcode/skills/prompt-improve/`
- **Chủ / lifecycle:** repo maintainers (`@hcongloi`) · version 2.0.0 · review tới 2026-03-28 · ngày ngừng dùng theo `.commandcode/skills/prompt-improve/README.md`.
- **Dùng khi:** bạn đưa một prompt cụ thể (dán hoặc đường dẫn file) và muốn cải thiện, làm cứng, review, sửa output/schema/validation, thêm few-shot/holdout/injection test, hoặc version prompt template.
- **Không dùng khi:** chỉ hỏi lý thuyết prompting không có prompt cụ thể, dịch tài liệu, viết testcase/EVD, sửa code sản phẩm, tạo/cập nhật skill/agent (dùng `skill-updater`/`skill-builder`), prompt ảnh/sáng tạo, shell/terminal prompt, UI dialog text.
- **Cách gọi:** `/prompt-improve <prompt hoặc đường dẫn file>` hoặc nói "tối ưu prompt này giúp mình: ...".
- **Cấu trúc:**
  - `SKILL.md` — trigger + workflow 7 bước (scope gate → analyse → rewrite → code validator → eval khi `--run` → vòng sửa ≤2 → deliver).
  - `README.md` — owner, version, review cadence, deprecation.
  - `references/checklist.md` — checklist P01–P10 + Skill S01, S03–S07 + ngưỡng trigger.
  - `references/permissions.md` — bảng quyền tool/script, giới hạn an toàn.
  - `references/script-review.md` — review script & dependency (Node builtins only; self-review, chờ peer review trong PR).
  - `assets/prompt-template.md` — template v2.
  - `scripts/validate-prompt.mjs`, `scripts/render-prompt.mjs` — script cố định read-only (validate cấu trúc; render strict + escape XML + hash).
  - `scripts/run-trigger-eval.mjs`, `scripts/run-skill-benchmark.mjs` — eval thật (cần `--run` + `ALLOW_MODEL_CALLS=1`), ghi kết quả vào `docs/skill-evidence/`.
  - `tests/trigger-cases.json` (38 prompt có nhãn), `tests/prompt-cases.json` (4 case benchmark), `tests/fixtures/*`, `tests/run-script-checks.mjs`.

### Kết quả kiểm thử skill (2026-12-28)
- Trigger eval: candidate v2 precision 100% / recall 100% / accuracy 100% trên 38 prompt có nhãn (baseline-v1 97.4% accuracy, baseline no-skill 65.8%); vượt ngưỡng team (precision ≥0.90, recall ≥0.85, accuracy ≥0.90).
- Benchmark trước/sau skill: baseline 0/4 pass (TB 1/11 check) → skill-guided 4/4 pass (TB 11/11 check).
- Script checks: 7/7 pass; S01 agent gọi đúng skill (`activate_skill`); S06 log thật validator FAIL 1/15 → sửa → PASS 16/16 (1 vòng ≤2).
- Chi tiết & bằng chứng: [`docs/skill-evidence/README.md`](../skill-evidence/README.md) · changelog: [`docs/skills-changelog.md`](skills-changelog.md).

## Agent: `prompt-improver`

- **Vị trí:** `.commandcode/agents/prompt-improver.md`
- **Dùng khi:** muốn giao hẳn việc cải thiện prompt cho một subagent (tự đọc file, viết lại, tạo validator, chạy evaluate, lưu artifact).
- **Command Code tự delegate** khi yêu cầu khớp mô tả; hoặc yêu cầu trực tiếp: "dùng agent prompt-improver để tối ưu prompt X".

## Agent: `skill-updater`

- **Vị trí:** `.commandcode/agents/skill-updater.md`
- **Dùng khi:** cần tạo/cập nhật/review skill `SKILL.md` hoặc agent file, giữ đúng spec frontmatter (name trùng thư mục, description ≤ 1024 ký tự, SKILL.md < 500 dòng), ghi changelog và verify bằng `cmdc skills list --debug`.
- Ghi changelog vào `docs/skills-changelog.md`.

## Lưu ý vận hành

- `.commandcode/skills/` và `.commandcode/agents/` được commit cùng repo; `.commandcode/taste/` được ignore.
- Skill/agent được quét lại mỗi lượt — không cần restart Command Code.
- Muốn dùng skill toàn máy thì copy `prompt-improve` sang `~/.commandcode/skills/` hoặc `cmdc skills add <owner/repo>` sau khi merge PR.
- PR thay đổi skill: **https://github.com/hcongloi/evd-workbench/pull/1** (branch `skill/prompt-improve-v2`; chờ đồng đội/mentor review & merge).
- Chạy lại kiểm tra script cố định: `node .commandcode/skills/prompt-improve/tests/run-script-checks.mjs`.
