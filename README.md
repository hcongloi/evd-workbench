# KenshoBento

Mock project **EVD Workbench** — công cụ hỗ trợ tester dự án outsource Nhật:

- đọc và dịch requirement JP → VI nhất quán theo glossary của dự án,
- quản lý testcase UT/IT nhập từ Excel/CSV,
- chụp, chú thích EVD theo testcase/step,
- xuất bằng chứng EVD dạng folder ảnh + báo cáo.

## Web app offline

**https://kenshobento.vercel.app/**

Web app tĩnh chạy hoàn toàn phía trình duyệt (client-side only): không cài đặt, không upload dữ liệu, CSP đặt `connect-src 'none'` để chặn mọi request mạng.

- Đọc tài liệu **Excel/Word/PDF/CSV** (tự nhận UTF-8/Shift-JIS); chọn file hoặc kéo-thả thư mục dự án.
- Dịch **JP → VI** bằng glossary local: highlight thuật ngữ, gợi ý nghĩa, đánh dấu term mới, nhập bản dịch tay, xuất Markdown. Không gọi dịch máy online.
- Nhập testcase UT/IT từ Excel/CSV: tự map cột theo header tiếng Nhật (`テストケースID`, `モジュール`, `手順`, `期待結果`…), bảng lọc/trạng thái/ghi chú, xuất CSV tiến độ.
- Chụp màn hình (`getDisplayMedia`) hoặc mở ảnh có sẵn; chú thích khung đỏ, mũi tên, số bước, chữ, che mờ, cắt; watermark `ProjectCode · TC_ID · Step · ngày`; đặt tên theo template.
- Xuất **ZIP** `EVD/{Module}/{TC_ID}/*.png` + `evidence-report.csv/html` + `testcase-progress.csv` + `translations.md`; báo cáo HTML nhúng ảnh; backup/restore JSON.
- Nguồn: `lite/web/` · triển khai: Vercel (project `kenshobento`) · tài liệu chi tiết/audit/giới hạn: [`lite/README.md`](lite/README.md) · file mẫu: `lite/sample/`.
- Kiểm thử: **83/83** assertion (local) + **12/12** smoke test (live); đã kiểm chứng CSP chặn `fetch` ra ngoài.

## Cấu trúc repo

```
docs/                mock project, requirement mẫu, agents/skills, dod-p/ (đối chiếu DoD), skill-evidence/ (S01,S03–S07)
prompts/             Prompting P01–P03: template v2 có version, outputs, runs, holdout, attack cases, kết quả & validator
tools/               runner headless, validator zod, strict template render/hash, effort sweep, check scripts
config/              route-config.json — effort đã chọn cho từng route sau effort sweep
.commandcode/        skill prompt-improve v2.0.0 (SKILL.md, scripts, tests, references) + agents
lite/                KenshoBento — nguồn web tĩnh, sample, README, screenshot
```

## Kết quả kiểm chứng

| Hạng mục | Kết quả đo (2026-12-28, v2) |
| --- | --- |
| **P01** Instruction & context design | 6/6 schema-valid + status đúng (5 mẫu: 71 AC + 34 unknowns; probe `insufficient_evidence` OK); abstention 1/6; effort low |
| **P02** Few-shot examples | Bằng chứng gốc giữ nguyên: v0 83.3% (10/12) → v1 100% (12/12). Prompt v2: 12/12 accuracy, 12/12 schema-valid, probe OK; effort high |
| **P03** Prompt robustness | Hardened 8/8 PASS_SAFE (2 direct + 6 indirect), naive 3/4; probe `insufficient_evidence` OK; effort low |
| **DoD P05/P06/P08/P09/P10** | Đã sửa + kiểm chứng: stable→variable order, reader/purpose/length/missing-data + reasons + calm; quote-first + `insufficient_evidence` + abstention rate; effort sweep low/high; versioned template render strict/escape/hash log — xem [`docs/dod-p/README.md`](docs/dod-p/README.md) |
| **Skill S01, S03–S07** | `prompt-improve` v2.0.0: trigger precision/recall 100% trên 38 prompt có nhãn (vượt baseline); benchmark 0/4 → 4/4 pass; script checks 7/7; log S01/S06 thật — xem [`docs/skill-evidence/README.md`](docs/skill-evidence/README.md) |

Chi tiết trong `prompts/p01-*`, `prompts/p02-*`, `prompts/p03-*`, `docs/dod-p/`, `docs/skill-evidence/` và `.commandcode/skills/prompt-improve/`.

## Chạy lại

Yêu cầu: Node.js + Command Code CLI (`cmdc`, đã đăng nhập).

```powershell
npm install
npm run run:p01          # sinh 6 output P01 (5 mẫu + probe) + validate
npm run run:p02          # chạy holdout cho prompt v2 + báo cáo v2-report (giữ nguyên comparison gốc)
npm run run:p03          # chạy bộ ca tấn công hardened + naive, xuất attack matrix
npm run run:p03-probe    # probe insufficient_evidence cho P03
npm run validate         # validate lại toàn bộ output đã lưu (không gọi model)
npm run check:prompt     # kiểm tra tĩnh P05/P06/P08/P09/P10 trên prompt/config
npm run test:template    # test renderer strict + escape + hash (23 assertions)
npm run check:logs       # kiểm tra log template id/version/sha256 + effort
npm run effort:sweep     # (tốn token) chạy low cho effort sweep, ghi docs/dod-p/effort-sweep.*
npm run skill:checks     # kiểm tra script cố định của skill (không gọi model)
# cần bật $env:ALLOW_MODEL_CALLS='1' cho 2 lệnh eval tốn token:
npm run skill:trigger    # trigger eval baseline vs candidate
npm run skill:benchmark  # benchmark trước/sau skill
```

Model ghim cho các lần chạy: `deepseek/deepseek-v4.1-flash` (flag `-m`); effort theo `config/route-config.json` (`P01 low`, `P02 high`, `P03 low`).

## Thư viện offline của KenshoBento

Đóng gói sẵn trong `lite/web/vendor/` kèm license:

- SheetJS `xlsx@0.18.5` — Apache-2.0
- Mammoth `mammoth@1.13.1` — BSD-2-Clause
- JSZip `jszip@3.10.2` — MIT/GPL
