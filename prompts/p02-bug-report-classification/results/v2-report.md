# P02 — Báo cáo prompt v2 (few-shot + cải thiện P05/P06/P08)

- Model: `deepseek/deepseek-v4.1-flash` · effort: `high`
- Holdout cố định (không đổi): `holdout/holdout.json` (holdout-v1, 12 case)
- Template v2: `p02-bug-report-classification` v2.0.0 · sha256 `38d4d64d96c9a3be684cd6b35ac18456f1d42abc7e8d1ccb93ebab121b03b453`
- Prompt: `prompts/p02-bug-report-classification/prompts/v2_few-shot.md`

## Kết quả v2

| Accuracy | Đúng | Schema-valid | Abstention rate | Retry |
| --- | --- | --- | --- | --- |
| 100.0% | 12/12 | 100% (12/12) | 0.0% (0/12) | 0 |

## Abstention probe

- expected `insufficient_evidence` → got `insufficient_evidence` (category `other`, ok=true)

## Đối chiếu bằng chứng P02 gốc (giữ nguyên)

- Bằng chứng P02 gốc (v0 zero-shot → v1 few-shot, mentor đã xác nhận) giữ nguyên trong results/comparison.md; v2 kế thừa few-shot và bổ sung P05/P06/P08. Holdout không đổi.
- v0 zero-shot: 83.3% (10/12)
- v1 few-shot: 100.0% (12/12)
- v2 hiện tại: 100.0% (12/12) — chênh vs v0 đóng băng: +2 case

## Chi tiết từng case (v2)

| Case | Gold | v2 dự đoán | evidence_status | Đúng |
| --- | --- | --- | --- | --- |
| BUG-001 | capture | capture | sufficient | ✅ |
| BUG-002 | capture | capture | sufficient | ✅ |
| BUG-003 | import_export | import_export | sufficient | ✅ |
| BUG-004 | import_export | import_export | sufficient | ✅ |
| BUG-005 | import_export | import_export | sufficient | ✅ |
| BUG-006 | naming_storage | naming_storage | sufficient | ✅ |
| BUG-007 | naming_storage | naming_storage | sufficient | ✅ |
| BUG-008 | ui_ux | ui_ux | sufficient | ✅ |
| BUG-009 | ui_ux | ui_ux | sufficient | ✅ |
| BUG-010 | performance | performance | sufficient | ✅ |
| BUG-011 | performance | performance | sufficient | ✅ |
| BUG-012 | other | other | sufficient | ✅ |
