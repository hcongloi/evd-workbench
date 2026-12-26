# REQ-EW-105 — Theo dõi trạng thái testcase và báo cáo tiến độ

## 1. Bối cảnh
Tester phải theo dõi từng testcase UT/IT trong nhiều ngày và báo cáo tiến độ hằng ngày cho leader. Hiện trạng thái ghi rải rác trên giấy/Excel.

## 2. Mục tiêu
Quản lý trạng thái từng testcase trong app, lưu tự động và xuất báo cáo tiến độ.

## 3. Mô tả chức năng
- Mỗi testcase có đúng một trạng thái: chưa đọc, đang test, pass, fail, blocked. Thay đổi trạng thái phải được lưu tự động ngay lập tức (tối đa 500 ms sau thao tác) và không cần bấm Lưu. Lý do: tester thao tác nhanh, mất trạng thái sẽ làm báo cáo sai.
- Khi chuyển sang fail, hệ thống phải yêu cầu nhập ghi chú lỗi (bắt buộc) và cho phép đính ảnh EVD; nếu người dùng bỏ trống ghi chú, không cho lưu trạng thái fail. Lý do: leader cần biết vì sao fail.
- Bảng testcase phải lọc được theo Module, Loại (UT/IT), Trạng thái và từ khóa trong vùng tìm kiếm trong vòng 300 ms với 5.000 testcase. Lý do: tester cần tìm nhanh testcase trong danh sách lớn.
- Màn hình tổng quan hiển thị số lượng và tỷ lệ % cho từng trạng thái theo từng module; số liệu phải cập nhật ngay khi trạng thái thay đổi. Lý do: leader đọc tỷ lệ pass để nắm tiến độ.
- Có thể hoàn tác (undo) thay đổi trạng thái gần nhất trong vòng 10 giây sau khi thao tác. Lý do: tránh click nhầm làm sai dữ liệu báo cáo.
- Xuất báo cáo tiến độ ra CSV với các cột: ProjectCode, Module, TC_ID, Type, Status, Note, UpdatedAt (ISO 8601), UpdatedBy. Lý do: leader cần file để tổng hợp vào báo cáo tuần.
- Toàn bộ trạng thái lưu trên máy local; không đồng bộ ra server nếu người dùng chưa bật đồng bộ. Lý do: NDA.
- Người dùng có thể xem lịch sử thay đổi trạng thái của một testcase (ai, khi nào, từ trạng thái nào sang trạng thái nào). Lý do: audit khi reviewer thắc mắc.
