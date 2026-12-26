# P02 — Bảng so sánh phiên bản prompt (bug report classification)

- Model ghim: `deepseek/deepseek-v4.1-flash`
- Holdout cố định: `holdout/holdout.json` (holdout-v1, 12 case)
- Thời điểm chạy: 2026-12-26T07:49:20.792Z

## Tổng hợp

| Phiên bản | Accuracy | Đúng | Schema-valid | Retry |
| --- | --- | --- | --- | --- |
| v0 — zero-shot baseline | 83.3% | 10/12 | 100% (12/12) | 0 |
| v1 — few-shot (5 ví dụ) | 100.0% | 12/12 | 100% (12/12) | 0 |

**Chênh lệch accuracy v1 − v0: +16.7 điểm % (+2 case).**

## Chi tiết từng case

| Case | Gold | v0 dự đoán | v0 đúng | v1 dự đoán | v1 đúng |
| --- | --- | --- | --- | --- | --- |
| BUG-001 | capture | capture | ✅ | capture | ✅ |
| BUG-002 | capture | ui_ux | ❌ | capture | ✅ |
| BUG-003 | import_export | import_export | ✅ | import_export | ✅ |
| BUG-004 | import_export | import_export | ✅ | import_export | ✅ |
| BUG-005 | import_export | import_export | ✅ | import_export | ✅ |
| BUG-006 | naming_storage | naming_storage | ✅ | naming_storage | ✅ |
| BUG-007 | naming_storage | naming_storage | ✅ | naming_storage | ✅ |
| BUG-008 | ui_ux | ui_ux | ✅ | ui_ux | ✅ |
| BUG-009 | ui_ux | ui_ux | ✅ | ui_ux | ✅ |
| BUG-010 | performance | performance | ✅ | performance | ✅ |
| BUG-011 | performance | performance | ✅ | performance | ✅ |
| BUG-012 | other | ui_ux | ❌ | other | ✅ |
