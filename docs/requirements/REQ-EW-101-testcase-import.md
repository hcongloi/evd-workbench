# REQ-EW-101 — Nhập testcase từ Excel/CSV

## 1. Bối cảnh
Tester làm dự án outsource Nhật nhận danh sách testcase UT/IT từ khách hàng dưới dạng Excel (.xlsx) hoặc CSV. Hiện tại tester phải nhập tay từng testcase vào công cụ, mất khoảng 20 phút cho mỗi đợt 200 testcase và dễ sai sót.

## 2. Mục tiêu
Cho phép import testcase từ file .xlsx/.csv vào project trong EVD Workbench, giữ đúng mã testcase theo file gốc để gắn với EVD sau này.

## 3. Mô tả chức năng
- Tester chọn file .xlsx hoặc .csv (UTF-8 hoặc Shift-JIS) từ máy. Hệ thống tự nhận diện dòng tiêu đề và ánh xạ các cột: Testcase ID, Module, Loại (UT/IT), Bước thực hiện, Kết quả mong đợi. Tên cột tiếng Nhật thông dụng như「テストケースID」「期待結果」phải được nhận diện tương đương.
- Nếu thiếu một trong ba cột bắt buộc (Testcase ID, Bước thực hiện, Kết quả mong đợi), hệ thống phải từ chối import và liệt kê chính xác tên cột thiếu. Lý do: testcase thiếu bước hoặc kết quả mong đợi không thể dùng để chụp EVD và sẽ làm hỏng mapping.
- Mỗi Testcase ID phải là duy nhất trong một lần import. Nếu có ID trùng, hệ thống giữ dòng đầu tiên, bỏ qua các dòng trùng và hiển thị cảnh báo kèm số dòng bị bỏ.
- Mỗi lần import tối đa 5.000 dòng; với file vượt giới hạn, hệ thống phải báo rõ giới hạn và không cố xử lý. Lý do: giữ UI phản hồi được trên máy tester cấu hình thấp.
- Sau khi import thành công, danh sách testcase phải hiển thị trong vòng 2 giây với file 1.000 dòng. Lý do: tester cần bắt đầu test ngay, không phải chờ.
- File CSV dùng encoding Shift-JIS (phổ biến với khách hàng Nhật) phải được tự nhận diện hoặc báo lỗi encoding rõ ràng; tuyệt đối không hiển thị ký tự lỗi (mojibake) trong danh sách testcase. Lý do: mojibake làm sai nội dung bước test và EVD.
- Toàn bộ quá trình import chạy trên máy local, không gửi file hoặc dữ liệu testcase ra server bên ngoài. Lý do: dữ liệu testcase thuộc NDA của khách hàng.
- Thông báo lỗi import sẽ hiển thị cho tester.
