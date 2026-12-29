# Script & dependency review — prompt-improve

Ngày review: 2026-12-28 · Người review: repo maintainers (`@hcongloi`) · Trạng thái: self-review pass, chờ đồng đội/mentor review trong PR.

## Inventory & dependency audit

| Script | LOC | Dependencies | Mạng / ghi file | Test |
| --- | --- | --- | --- | --- |
| `scripts/validate-prompt.mjs` | 76 | Node builtins `fs`, `path`, `process` | Không mạng; chỉ đọc | `docs/skill-evidence/script-checks.log` (draft xấu → FAIL, draft đã sửa → PASS) |
| `scripts/render-prompt.mjs` | 75 | Node builtins `fs`, `path`, `crypto`, `process` | Không mạng; chỉ đọc; in stdout | `docs/skill-evidence/script-checks.log` (thiếu biến → MISSING_VARIABLE; đủ biến → escape + hash) |
| `scripts/run-trigger-eval.mjs` | 292 | Node builtins + `cmdc` CLI (chỉ khi `--run`) | Ghi kết quả JSON/MD vào `docs/skill-evidence/`; gọi model qua CLI stdin | `docs/skill-evidence/trigger-eval.json` |
| `scripts/run-skill-benchmark.mjs` | 252 | Node builtins + `cmdc` CLI (chỉ khi `--run`) | Ghi kết quả JSON/MD vào `docs/skill-evidence/`; gọi model qua CLI stdin | `docs/skill-evidence/skill-benchmark.json` |
| `tests/run-script-checks.mjs` | 74 | Node builtins `fs`, `path`, `child_process` (chạy đúng script node cố định) | Ghi log vào `docs/skill-evidence/script-checks.log` | tự kiểm tra: 7/7 assertions |

- Không có thư viện npm bên thứ ba trong runtime script (Node builtins only). Project-level validators dùng `zod` đã có sẵn trong `package.json` — không thêm mới.
- Không có `eval`, `new Function`, `child_process` trong script validate/render; hai script eval spawn đúng `cmdc` headless với prompt gửi qua stdin, không truyền user input vào shell args.

## Checklist review
- [x] Đường dẫn validate/render bị giới hạn trong `process.cwd()` (chặn `..` traversal / absolute ngoài workspace) bằng `path.resolve` + kiểm tra prefix.
- [x] Script validate/render không ghi file, không gọi mạng, không đọc `.env`/secret, không spawn child process.
- [x] Eval script yêu cầu `--run` + `ALLOW_MODEL_CALLS=1`, có timeout, log model/effort/timestamp/raw; không retry vô hạn (tối đa 1 retry khi output không parse/validate).
- [x] Exit code rõ ràng: 0 pass, 1 validation fail, 2 template/missing-variable error; lỗi được in ra stderr/stdout đúng cách.
- [x] Không dùng chuỗi rỗng/null làm biến template; escape XML `& < >`; hash sha256 tính trên toàn file template.
- [x] Không ghi secret/cookie/token vào output/log.
- [ ] Đồng đội/mentor review trong PR (pending — xem link PR trong `docs/skill-evidence/README.md`).

## Cách chạy lại kiểm tra
```powershell
node .commandcode/skills/prompt-improve/tests/run-script-checks.mjs
```
