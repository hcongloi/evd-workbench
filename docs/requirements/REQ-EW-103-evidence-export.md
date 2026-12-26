# REQ-EW-103 — Xuất bằng chứng (EVD) ra folder và Excel

## 1. Bối cảnh
Khách hàng Nhật yêu cầu nộp EVD theo cấu trúc thư mục và file Excel evidence có ảnh nhúng đúng dòng testcase. Tester hiện chèn ảnh thủ công, mất khoảng 1–2 giờ mỗi đợt test.

## 2. Mục tiêu
Xuất EVD đã chụp thành (a) cấu trúc thư mục ảnh và (b) file Excel evidence chèn ảnh đúng vị trí, giữ định dạng template.

## 3. Mô tả chức năng
- Tên file ảnh xuất ra phải theo template cấu hình được: {ProjectCode}_{TC_ID}_{StepNo}_{YYYYMMDD}_{Seq}.png, ví dụ JPX_TC_UT_001_02_20261226_01.png. Lý do: khách hàng Nhật kiểm tra tên file theo checklist nộp bài.
- Ảnh phải được lưu vào cấu trúc thư mục EVD/{Module}/{TC_ID}/. Nếu Module chứa ký tự không hợp lệ trên Windows (\ / : * ? " < > |), hệ thống thay bằng dấu gạch dưới và ghi log cảnh báo. Lý do: tránh lỗi tạo thư mục.
- Nếu một testcase không có ảnh EVD nào, khi xuất phải tạo một dòng đánh dấu NO_EVIDENCE trong Excel evidence thay vì bỏ qua testcase đó. Lý do: reviewer cần thấy testcase chưa có bằng chứng, không được che giấu.
- File Excel evidence phải chèn ảnh vào đúng dòng của testcase tương ứng và giữ nguyên tên sheet, style, công thức của template gốc. Lý do: template là của khách hàng, sửa cấu trúc sẽ bị từ chối.
- Ảnh nhúng trong Excel phải được thu nhỏ để hiển thị trong ô tối đa 640x480 px nhưng vẫn giữ tỷ lệ; file ảnh gốc không bị thay đổi. Lý do: file Excel không vượt giới hạn dung lượng nộp.
- Ảnh lớn hơn 2 MB khi xuất folder phải được nén xuống tối đa 2 MB (PNG hoặc JPEG) và ghi log. Lý do: giới hạn upload của hệ thống khách hàng.
- Excel xuất ra phải mở được trên Microsoft Excel 2016 trở lên và LibreOffice Calc mà không có cảnh báo sửa file. Lý do: tester và reviewer có thể dùng bộ Office khác nhau.
- Quá trình xuất chạy local, không gửi dữ liệu ra ngoài. Lý do: NDA.
