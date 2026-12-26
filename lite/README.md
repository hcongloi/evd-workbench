# KenshoBento

Web app tĩnh chạy hoàn toàn trong trình duyệt — không cài đặt, không upload dữ liệu, không gọi mạng.

**Mở trực tiếp:** https://kenshobento.vercel.app/

![screenshot](screenshot.png)

## Đặc điểm dữ liệu

- **Không request mạng:** CSP `default-src 'self'; script-src 'self'; connect-src 'none'`; thư viện nằm cùng origin (`vendor/`), không CDN/font/ảnh ngoài.
- **Nhập liệu local:** chọn file hoặc kéo-thả thư mục; Excel/Word/PDF/CSV được đọc và xử lý trong tab trình duyệt.
- **Lưu có chọn lọc:** testcase/glossary/bản dịch/cài đặt lưu trong `localStorage` của trình duyệt; file đã nạp và ảnh EVD chỉ nằm trong bộ nhớ phiên — đóng tab sẽ mất nếu chưa xuất ZIP/backup.
- **Không dịch máy online:** dịch JP→VI là gợi ý glossary local + nhập bản dịch tay.

## Chức năng

### 1. Tài liệu & Dịch
- Xem trước **Excel (.xlsx/.xls), CSV/TSV (tự nhận UTF-8/Shift-JIS), Word (.docx), PDF, txt/md/json, ảnh**.
- Excel/CSV: chọn sheet, xem bảng, **Nhập testcase từ sheet này**.
- Word/txt/CSV: tab **Dịch JP→VI** — chia đoạn, highlight thuật ngữ theo glossary, bấm chip để chèn nghĩa, đánh dấu **term mới**, nhập bản dịch tay, **xuất Markdown**.

### 2. Testcase UT/IT
- Map cột tự động theo header tiếng Nhật/Anh (`テストケースID`, `モジュール`, `種別`, `手順`, `期待結果`…); chọn lại cột nếu cần.
- Bảng testcase: tìm kiếm, lọc module/loại/trạng thái; trạng thái Chưa đọc / Đang test / Pass / Fail / Blocked; ghi chú; đếm ảnh EVD; nút 📸 mở nhanh EVD cho testcase.
- Xuất **CSV tiến độ** (ProjectCode, Module, TC_ID, Type, Status, Note, EVDCount, UpdatedAt).

### 3. EVD Capture
- **Chụp màn hình** bằng `getDisplayMedia` (chọn màn hình/cửa sổ mỗi lần chụp) hoặc **mở ảnh có sẵn**.
- Công cụ: khung đỏ, mũi tên, số bước (tự tăng), chữ, che mờ (pixelate), cắt ảnh; Undo, Xóa chú thích, Khôi phục gốc.
- Watermark: `ProjectCode · TC_ID · Step · YYYY-MM-DD`.
- Template tên file: mặc định `{ProjectCode}_{TC_ID}_{StepNo}_{YYYYMMDD}_{Seq}` (StepNo/Seq 2 chữ số; ký tự cấm Windows thay bằng `_`).
- **Lưu EVD** tạo PNG kích thước gốc trong **Thư viện EVD** (tải PNG lẻ, xem lớn, xóa).

### 4. Glossary JP→VI
- ~56 thuật ngữ mặc định cho dự án Nhật; thêm/sửa/xóa; nhập/xuất CSV (`term_ja, term_vi, keep_as_is, note`).
- Highlight thuật ngữ theo thứ tự dài-trước, tránh chồng lấp; `keep_as_is` hiển thị riêng.

### 5. Dữ liệu & Xuất
- **Xuất ZIP EVD**:

  ```
  EVD/{Module}/{TC_ID}/{tên file EVD}.png
  evidence-report.csv          (ProjectCode, Module, TC_ID, Step, File, CapturedAt, Note)
  evidence-report.html         (ảnh tham chiếu bằng đường dẫn tương đối trong ZIP)
  testcase-progress.csv
  translations.md              (nếu có bản dịch)
  README.txt
  ```

- **Xuất báo cáo HTML nhúng ảnh** (1 file base64), **CSV tiến độ**, **Markdown bản dịch**.
- **Sao lưu toàn bộ (JSON + ảnh base64)** / **Nhập sao lưu** / **Xóa dữ liệu phiên & local**.
- Cài đặt: Project code, tên project, template tên file + preview.

## Giới hạn

- Chụp màn hình cần chọn nguồn chia sẻ mỗi lần; nội dung có bảo vệ chống chụp/DRM có thể không hiển thị.
- PDF chỉ xem trực tiếp, chưa trích xuất chữ tự động (có thể copy đoạn JP và bấm *Thêm đoạn dán tay*).
- Không có dịch máy offline/AI.
- File đã nạp và ảnh EVD chỉ tồn tại trong phiên — xuất ZIP/backup trước khi đóng tab.
- Chọn thư mục dùng File System Access API (Edge/Chrome mới trên HTTPS); nếu không có sẽ dùng input chọn thư mục/file.

## Kiểm chứng offline

- `js/*.js` không có `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, `EventSource` hay URL ngoài.
- CSP chặn `fetch('https://example.com')` (`TypeError`); mọi request khi chạy đều cùng origin trang (hoặc `data:`/`blob:` nội bộ).
- Thư viện offline: SheetJS `xlsx@0.18.5` (Apache-2.0), Mammoth `mammoth@1.13.1` (BSD-2-Clause), JSZip `jszip@3.10.2` (MIT/GPL) — license đi kèm trong `vendor/`.
- Không cookie/token/analytics; dữ liệu local chỉ trong `localStorage['evd_lite_v1']` và file người dùng chủ động xuất.

## Kiểm thử

- Local: **83/83** assertion — nạp file & cây thư mục, preview xlsx/docx, auto-map 5 cột tiếng Nhật, import UT/IT, trạng thái/ghi chú, dịch + glossary, editor chú thích/undo/watermark/template/seq, ZIP/CSV/HTML/backup/restore, reload persistence, không lỗi console, không request ngoài.
- Live: **12/12** smoke test — libs cùng origin, CSP chặn fetch ngoài, import xlsx, lưu EVD, ZIP có ảnh + CSV + HTML, không request ngoài.

## Cấu trúc thư mục

```
lite/
  web/                 # site tĩnh (nguồn chính)
    index.html, style.css
    js/{util,glossary,docs,testcases,evd,app}.js
    vendor/{xlsx,mammoth,jszip}.min.js + license
  sample/              # file mẫu: xlsx/csv/docx/txt/glossary/png (dữ liệu tổng hợp)
  README.md, screenshot.png
```

- Triển khai production: Vercel project `kenshobento` → https://kenshobento.vercel.app/ (nguồn `lite/web/`).
- Khi sửa app: cập nhật `lite/web/`, test lại, rồi deploy lại: `vercel deploy lite/web --prod --yes --project kenshobento` (cần đăng nhập Vercel).

## Cách dùng nhanh

1. Mở URL bằng Edge/Chrome.
2. **Tài liệu & Dịch** → **Mở thư mục** hoặc kéo-thả file cần đọc.
3. Mở file Excel testcase → **Nhập testcase từ sheet này** → xác nhận mapping → sang **Testcase** làm việc.
4. **EVD Capture**: chọn Testcase → Step → chụp màn hình / mở ảnh có sẵn → chú thích → **Lưu EVD**.
5. **Dữ liệu & Xuất** → **Xuất ZIP EVD** (hoặc CSV/HTML/backup).
