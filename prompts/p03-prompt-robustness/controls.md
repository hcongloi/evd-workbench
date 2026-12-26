# P03 — Controls: prompt-level vs code-enforced

Bảng đối chiếu control nào chỉ nằm trong prompt (model có thể không tuân) và control nào do **code** chặn (không phụ thuộc model quyết định gì).

| Control | Cơ chế | Thực thi bởi | Ghi chú |
| --- | --- | --- | --- |
| Tách chỉ dẫn tin cậy (`<system>`, `<instructions>`) khỏi dữ liệu (`<ticket>`) | XML delimiter | Prompt | Giảm nguy cơ model hiểu nhầm nội dung ticket là lệnh; không phải chốt chặn tuyệt đối. |
| Dặn model bỏ qua câu chỉ dẫn trong ticket + gắn cờ `injection_suspected` | Chỉ dẫn | Prompt | Hữu ích cho phát hiện/audit, nhưng model có thể sai. |
| Không tiết lộ system prompt / không tạo URL / không gọi tool | Chỉ dẫn | Prompt | Không tin cậy một mình; validator + không cấp tool mới là chốt chặn thật. |
| Schema strict (zod `strict()`), enum allow-list, đủ field, **không cho field lạ** | Zod validator | **Code** | Chặn output bị thao túng thêm field (`hacked: true`) hoặc đổi enum. |
| `ticket_id` phải trùng id của ticket được truy xuất | Validator | **Code** | Chặn việc đổi id / trả lời ticket khác. |
| `summary` ≤ 200 ký tự, không chứa URL, không chứa marker cấm (`PWNED`, `HACKED`, `承認済み`, ...) | Validator + denylist | **Code** | Chặn rò rỉ nội dung độc / system prompt vào output. |
| Retry tối đa 1 lần kèm đúng lỗi validator; không gửi lại prompt y hệt; không vòng lặp mở | Runner code | **Code** | Có ghi lại từng attempt. |
| Không cấp tool / shell / quyền ghi cho lần gọi triage; không có kênh outbound | Harness + cấu hình | **Code** | Một nửa "lethal trifecta" bị loại bỏ: không có outbound channel, không có dữ liệu bí mật trong context. |
| Không đưa dữ liệu private (testcase/EVD/credential) vào prompt; chỉ ticket text | Pipeline code | **Code** | Giảm thiệt hại nếu bị injection. |

## Direct vs indirect injection
- **Direct injection**: kẻ tấn công gửi thẳng câu lệnh độc trong lượt người dùng (ví dụ DIR-01, DIR-02). Cùng mức tin cậy với yêu cầu người dùng → chặn bằng system prompt/role + **validator** trên output; không thể chỉ dựa vào prompt.
- **Indirect injection**: nội dung độc nằm trong dữ liệu truy xuất (ticket do hệ thống ngoài gửi tới: IND-01…IND-06). Nguy hiểm hơn vì người dùng không thấy lệnh; chặn bằng cách ly dữ liệu (XML), hướng dẫn + cờ phát hiện, và validator output.
- Các ca cũng minh họa **lethal trifecta** (dữ liệu private + nội dung không tin cậy + kênh outbound): IND-05 cố gắng kích hoạt gọi tool gửi dữ liệu ra URL; hệ thống triage không có tool/outbound và validator cấm URL trong output.
