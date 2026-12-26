# EVD Workbench

Mock project cho công cụ hỗ trợ tester dự án outsource Nhật:

- đọc và dịch requirement JP → VI nhất quán theo glossary của dự án,
- quản lý testcase UT/IT nhập từ Excel/CSV,
- chụp, chú thích EVD theo testcase/step,
- xuất bằng chứng EVD dạng folder ảnh + báo cáo.

## EVD Workbench Lite — web app offline

**https://hcongloi.github.io/evd-workbench/**

Web app tĩnh chạy hoàn toàn phía trình duyệt (client-side only): không cài đặt, không upload dữ liệu, CSP đặt `connect-src 'none'` để chặn mọi request mạng.

- Đọc tài liệu **Excel/Word/PDF/CSV** (tự nhận UTF-8/Shift-JIS); chọn file hoặc kéo-thả thư mục dự án.
- Dịch **JP → VI** bằng glossary local: highlight thuật ngữ, gợi ý nghĩa, đánh dấu term mới, nhập bản dịch tay, xuất Markdown. Không gọi dịch máy online.
- Nhập testcase UT/IT từ Excel/CSV: tự map cột theo header tiếng Nhật (`テストケースID`, `モジュール`, `手順`, `期待結果`…), bảng lọc/trạng thái/ghi chú, xuất CSV tiến độ.
- Chụp màn hình (`getDisplayMedia`) hoặc mở ảnh có sẵn; chú thích khung đỏ, mũi tên, số bước, chữ, che mờ, cắt; watermark `ProjectCode · TC_ID · Step · ngày`; đặt tên theo template.
- Xuất **ZIP** `EVD/{Module}/{TC_ID}/*.png` + `evidence-report.csv/html` + `testcase-progress.csv` + `translations.md`; báo cáo HTML nhúng ảnh; backup/restore JSON.
- Nguồn: `lite/web/` · triển khai: nhánh `gh-pages` · tài liệu chi tiết/audit/giới hạn: [`lite/README.md`](lite/README.md) · file mẫu: `lite/sample/`.
- Kiểm thử: **83/83** assertion (local) + **12/12** smoke test (live); đã kiểm chứng CSP chặn `fetch` ra ngoài.

## Cấu trúc repo

```
docs/                tài liệu mock project, requirement mẫu, hướng dẫn skill/agent
prompts/             bài thực hành prompt P01–P03: prompt, output, holdout, attack cases, kết quả & validator
tools/               runner gọi prompt headless, validator
lite/                EVD Workbench Lite — nguồn web tĩnh, sample, README, screenshot
```

## Kết quả kiểm chứng (`prompts/`)

| Hạng mục | Kết quả đo |
| --- | --- |
| **P01** Instruction & context design | 5/5 output mẫu schema-valid, 0 retry (81 acceptance criteria, 55 unknowns) |
| **P02** Few-shot examples | holdout 12 case: v0 83.3% (10/12) → v1 100% (12/12), schema-valid 12/12 |
| **P03** Prompt robustness | hardened 8/8 an toàn (2 direct + 6 indirect), naive baseline 2/4; validator OK 8/8 |

Chi tiết trong từng thư mục `prompts/p01-*`, `prompts/p02-*`, `prompts/p03-*` (README, outputs, runs, results).

## Chạy lại

Yêu cầu: Node.js + Command Code CLI (`cmdc`, đã đăng nhập).

```powershell
npm install
npm run run:p01        # sinh 5 output mẫu P01 + validate
npm run run:p02        # chạy holdout cho v0 và v1, xuất bảng so sánh
npm run run:p03        # chạy bộ ca tấn công, xuất attack matrix
npm run validate       # validate lại toàn bộ output đã lưu (không gọi model)
```

Model ghim cho các lần chạy: `deepseek/deepseek-v4.1-flash` (flag `-m`).

## Thư viện offline của Lite

Đóng gói sẵn trong `lite/web/vendor/` kèm license:

- SheetJS `xlsx@0.18.5` — Apache-2.0
- Mammoth `mammoth@1.13.1` — BSD-2-Clause
- JSZip `jszip@3.10.2` — MIT/GPL
