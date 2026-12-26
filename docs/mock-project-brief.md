# Mock Project Brief — EVD Workbench

## Ai dùng
- **Tester/QA** làm dự án outsource cho khách hàng Nhật (UT/IT), thường xuyên phải đọc requirement tiếng Nhật, dịch tài liệu cho team Việt, quản lý danh sách testcase và nộp EVD (evidence) cho từng bước kiểm thử.
- **Leader/reviewer** người review tiến độ test và EVD trước khi gửi khách hàng.

## Giải quyết việc gì
1. **Đọc hiểu & dịch tài liệu JP → VI**: requirement tiếng Nhật được dịch song song, nhất quán theo glossary thuật ngữ của từng dự án (ví dụ「不具合」luôn là "lỗi").
2. **Làm quen & quản lý testcase**: import testcase UT/IT từ Excel/CSV (kể cả file Shift-JIS), xem bước thực hiện / kết quả mong đợi, theo dõi trạng thái chưa đọc → đang test → pass/fail/blocked.
3. **Chụp EVD nhanh, đúng testcase**: phím tắt toàn cục → chọn vùng/toàn màn hình → vẽ khung đỏ, mũi tên, đánh số bước, che thông tin nhạy cảm → watermark `TC_ID + step + ngày` → tự đặt tên file theo convention.
4. **Xuất bằng chứng**: xuất folder ảnh đúng cấu trúc `EVD/{Module}/{TC_ID}/` và file Excel evidence chèn ảnh vào đúng dòng testcase, giữ nguyên template của khách hàng.

## Cách làm đã chọn
- **Desktop app local-first** (Electron + React + TypeScript). Mọi dữ liệu testcase/EVD/glossary lưu trên máy tester, không upload ra ngoài — đáp ứng NDA của khách hàng Nhật.
- Import/export Excel & CSV dùng thư viện xử lý xlsx; xuất Excel evidence dùng ExcelJS (chèn ảnh, giữ style).
- Chụp màn hình bằng overlay trong suốt chọn vùng; annotation bằng Canvas; lưu PNG local.
- Dịch tài liệu dùng AI API **tuỳ chọn** do người dùng tự cấu hình; khi chưa cấu hình vẫn dịch tay theo từng đoạn với glossary.
- Không cần server, không cần tài khoản, không đồng bộ đám mây.

## Vì sao đây là cách đơn giản nhất đủ dùng
- Pain point chính là thao tác lặp trên máy cá nhân (chụp ảnh, đặt tên, chèn Excel, dịch tài liệu) → giải quyết local là đủ, không cần hạ tầng phức tạp.
- Giữ dữ liệu local là yêu cầu bắt buộc (NDA), đồng thời đơn giản hơn nhiều so với web app có auth/server.
- MVP giới hạn ở 4 nhóm chức năng trên; các phần AI/agent chỉ là tuỳ chọn, có thể bật sau.

## Demo/kiểm chứng dự kiến
- Kịch bản demo: import file testcase 20 dòng (có tiếng Nhật) → chụp 3 ảnh EVD cho 1 testcase → xuất folder + Excel evidence → mở Excel kiểm tra ảnh đúng dòng.
- Thước đo: thời gian xử lý 1 testcase có EVD giảm từ ~4 phút thao tác tay xuống < 1 phút.
