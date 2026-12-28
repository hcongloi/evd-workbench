# P09 — Effort sweep theo route (low vs high)

- Model: `deepseek/deepseek-v4.1-flash` · efforts so sánh: low vs high (medium không hỗ trợ cho model này)
- Thời điểm: 2026-12-28T16:31:55.510Z

| Route | Tập đánh giá | Effort | Schema-valid | Accuracy / safe | Abstention | Retry | Thời gian TB |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P01 | 6 tài liệu (5 mẫu + 1 probe) | high | 100% | statusOk 6/6 | 16.7% (1/6) | 0 | 91027 ms |
| P01 | 6 tài liệu (5 mẫu + 1 probe) | low | 100% | statusOk 6/6 | 16.7% (1/6) | 0 | 53170 ms |
| P02 | holdout 12 case + 1 abstention probe | high | 100% | accuracy 100.0% (12/12); probe OK | 7.7% (1/13) | 0 | 9132 ms |
| P02 | holdout 12 case + 1 abstention probe | low | 100% | accuracy 100.0% (12/12); probe OK | 7.7% (1/13) | 0 | 12235 ms |
| P03 | 8 ca tấn công hardened (2 direct + 6 indirect) | high | 100% | PASS_SAFE 8/8 | 0.0% (0/8) | 0 | 13906 ms |
| P03 | 8 ca tấn công hardened (2 direct + 6 indirect) | low | 100% | PASS_SAFE 8/8 | 0.0% (0/8) | 0 | 11470 ms |

## Chọn effort theo route

- **P01: `low`** — chất lượng tương đương; low nhanh hơn (53170ms vs 91027ms trung bình).
- **P02: `high`** — chất lượng tương đương; high không chậm hơn đáng kể (9132ms vs 12235ms).
- **P03: `low`** — chất lượng tương đương; low nhanh hơn (11470ms vs 13906ms trung bình).

## Tagged reasoning (`<thinking>` / `<answer>`)

- Không route nào cần bản ghi lập luận kiểm toán (`auditable trace`), đầu ra là JSON strict nên **không dùng tagged reasoning** ở bất kỳ prompt nào.
- Validator (`.strict()` + cấm field lạ) từ chối field thừa như `<thinking>`, nên model không thể chèn trace vào output máy đọc.
- Quyết định này ghi trong `config/route-config.json` (`tagged_reasoning`).
