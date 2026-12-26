# REQ-EW-104 — Glossary và dịch tài liệu JP→VI nhất quán

## 1. Bối cảnh
Tài liệu requirement của khách hàng Nhật chủ yếu bằng tiếng Nhật; tester cần đọc hiểu và dịch lại cho team Việt. Cùng một thuật ngữ hiện được mỗi người dịch một kiểu (ví dụ「不具合」lúc thì "lỗi", lúc thì "sự cố"), gây hiểu sai khi viết testcase.

## 2. Mục tiêu
Quản lý glossary thuật ngữ theo dự án và dùng nó khi dịch requirement, để bản dịch nhất quán và truy vết được.

## 3. Mô tả chức năng
- Glossary lưu theo từng project, hỗ trợ nhập/xuất CSV với các cột: term_ja, term_vi, keep_as_is (true/false), note. Lý do: team cần chia sẻ glossary qua file và review cùng nhau.
- Khi dịch tài liệu, mọi thuật ngữ có trong glossary phải được dịch đúng theo term_vi; với thuật ngữ keep_as_is=true, phải giữ nguyên tiếng Nhật kèm bản dịch trong ngoặc ở lần xuất hiện đầu tiên (ví dụ「不具合」(lỗi)). Lý do: có thuật ngữ khách hàng yêu cầu giữ nguyên trong tài liệu chính thức.
- Kết quả dịch hiển thị song song: đoạn gốc tiếng Nhật bên trái, bản dịch tiếng Việt bên phải, theo từng đoạn/câu. Lý do: tester cần đối chiếu nhanh với bản gốc khi review.
- Thuật ngữ xuất hiện trong tài liệu nhưng chưa có trong glossary phải được đánh dấu "term mới" trong bản dịch và liệt kê trong báo cáo sau khi dịch. Lý do: để team bổ sung glossary cho các đợt sau.
- Hệ thống không được tự bịa nghĩa thuật ngữ chuyên ngành khi glossary không có: phải giữ nguyên từ tiếng Nhật và đánh dấu term mới. Lý do: dịch sai thuật ngữ sẽ dẫn tới testcase sai yêu cầu.
- Bản dịch phải lưu lại lịch sử phiên bản theo tài liệu và người thực hiện; có thể xem lại bản dịch trước đó. Lý do: khi requirement thay đổi cần so sánh.
- Ngôn ngữ đích mặc định là tiếng Việt; không hỗ trợ ngôn ngữ khác trong phiên bản này.
- Dịch chạy bằng kết nối AI tùy chọn do người dùng cấu hình; nếu chưa cấu hình, tester vẫn có thể nhập bản dịch thủ công theo từng đoạn. Lý do: không phải dự án nào cũng được phép gửi tài liệu ra ngoài.
- Không gửi tài liệu ra ngoài khi người dùng chưa bật kết nối AI. Lý do: NDA.
