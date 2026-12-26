# P02 — Few-shot examples

**Bài tập:** Dùng ví dụ để output ổn định.
**Bài mẫu:** phân loại bug report.
**Cần nộp:** link prompt có ví dụ, **tập holdout** và **bảng so sánh ít nhất hai phiên bản**.

## Hai phiên bản prompt
| Version | File | Mô tả |
| --- | --- | --- |
| **v0** (baseline) | `prompts/v0_zero-shot.md` | Bản nháp đầu: chỉ nêu tên 6 nhóm, chưa có định nghĩa và chưa có ví dụ. |
| **v1** (few-shot) | `prompts/v1_few-shot.md` | Có định nghĩa từng nhóm + quy tắc chọn theo root cause + **5 ví dụ đa dạng** trong `<example>` (mỗi ví dụ gồm `<report>` + `<output>` đúng hệt định dạng cần nhận). Ví dụ tách riêng khỏi `<instructions>`. |

## Tập holdout
- `holdout/holdout.json`: **12 bug report cố định**, gán nhãn thủ công (gold), phủ đủ 6 nhóm; không chỉnh sửa sau khi chốt.
- Mỗi case được chạy **riêng lẻ** (một report một lần gọi), cùng model đã ghim `deepseek/deepseek-v4.1-flash`, temperature/effort mặc định như nhau giữa v0 và v1.

## Cách đo
- **Schema-valid %**: output parse được JSON + đúng schema `{"report_id", "category"}` (zod strict).
- **Accuracy**: `category` trùng nhãn gold.
- **Bảng so sánh**: sinh tự động ra `results/comparison.md` + `results/comparison.json` từ kết quả chạy thật.
- Retry policy: nếu sai schema, gửi lại tối đa 1 lần kèm lỗi validator cụ thể (không bao giờ gửi lại y hệt prompt cũ).

## Cách chạy
```powershell
node tools/run-p02.mjs
```

## Kết quả chạy thật (2026-12-26)
| Version | Accuracy | Đúng | Schema-valid | Retry |
| --- | --- | --- | --- | --- |
| v0 zero-shot baseline | 83.3% | 10/12 | 12/12 | 0 |
| v1 few-shot (5 ví dụ) | 100.0% | 12/12 | 12/12 | 0 |

- Chênh lệch: **+2 case / +16.7 điểm % accuracy** trên cùng holdout 12 case.
- Chi tiết: `results/comparison.md`, `results/comparison.json`, `outputs/v0.json`, `outputs/v1.json`, log từng lần gọi ở `runs/v0`, `runs/v1`.
- Kết quả/minh chứng nằm trong `outputs/`, `runs/` và `results/` của thư mục này.
