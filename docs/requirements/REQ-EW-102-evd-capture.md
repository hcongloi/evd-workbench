# REQ-EW-102 — Chụp và chú thích EVD

## 1. Bối cảnh
Khi thực hiện UT/IT, tester phải nộp ảnh EVD chứng minh từng bước kiểm thử. Thao tác hiện tại là chụp màn hình bằng Snipping Tool, dán vào Word, tự đánh số bước và đặt tên lại — dễ nhầm ảnh giữa các testcase.

## 2. Mục tiêu
Cung cấp luồng chụp EVD ngay trong EVD Workbench, ảnh gắn đúng testcase/step và có chú thích rõ ràng.

## 3. Mô tả chức năng
- Người dùng bấm phím tắt toàn cục (mặc định Ctrl+Shift+E) để bắt đầu chụp. Trong vòng 3 giây tính từ lúc bấm phím tắt, overlay chọn vùng phải hiển thị trên màn hình đang có con trỏ. Lý do: tester cần chụp nhanh khi màn hình ứng dụng đang ở trạng thái đúng.
- Hệ thống chỉ chụp vùng người dùng chọn hoặc toàn bộ màn hình khi người dùng chọn rõ chế độ full-screen; không được tự lưu ảnh toàn màn hình khi người dùng đang chọn vùng. Lý do: tránh lộ thông tin ngoài vùng cần chứng minh và tránh nộp ảnh sai phạm vi.
- Sau khi chụp, ảnh phải được hiển thị ngay trong cửa sổ chú thích, cho phép vẽ khung đỏ, mũi tên, đánh số bước và che mờ (blur) vùng nhạy cảm. Mỗi thao tác chú thích phải hoàn tác được tối thiểu 10 bước gần nhất. Lý do: tester thường che thông tin khách hàng trước khi nộp EVD.
- Ảnh xuất ra phải có watermark gồm mã testcase, số bước và ngày chụp theo định dạng YYYY-MM-DD. Lý do: người review Nhật cần đối chiếu ảnh với testcase khi nhận nhiều file.
- Hỗ trợ chụp trên mọi màn hình trong cấu hình nhiều màn hình; overlay phải xuất hiện trên đúng màn hình đang thao tác. Lý do: nhiều tester dùng hai màn hình (một màn hình tài liệu, một màn hình app).
- Ảnh EVD lưu dưới định dạng PNG và chỉ lưu trên máy local. Lý do: yêu cầu NDA, không upload đám mây.
- Ảnh phải được lưu ngay sau khi người dùng bấm Lưu, không chờ export; thời gian lưu tối đa 1 giây cho ảnh 1920x1080. Lý do: tránh mất ảnh khi app bị đóng đột ngột.
- Phím tắt mặc định có thể thay đổi trong phần cài đặt.
