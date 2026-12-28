# S06 — Workflow có điểm quyết định + vòng sửa lỗi (giới hạn 2 lần)

- **SKILL.md:** `.commandcode/skills/prompt-improve/SKILL.md` — bước 1 scope gate → 2 analyse (chạy validator) → 3 rewrite theo template → 4 code validator → 5 eval khi `--run` → 6 bounded fix loop (max 2) → 7 deliver.
- **Log thật:** [`s06-demo-run.log`](./s06-demo-run.log) (từ run `cmdc` + kiểm tra lại độc lập). Input: [`s06-demo-input.prompt.md`](./s06-demo-input.prompt.md) · Output: [`s06-demo-output.prompt.md`](./s06-demo-output.prompt.md).
- **Diễn biến run thật:** đọc SKILL.md/template/checklist → chạy `validate-prompt.mjs` → FAIL (1/15 pass, 14 fail) → sửa `draft-bad.prompt.md` theo template v2 → chạy lại → PASS 16/16 → dừng sau 1 vòng sửa (≤ 2). Không sửa file khác.
- **Validator độc lập trên output cuối:** exit=0 (PASS nếu 0).
- **Ngưỡng an toàn:** vòng sửa giới hạn 2 lần trong SKILL.md; script validate/render là fixed script chỉ đọc; không lặp vô hạn.
