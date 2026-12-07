# Báo Cáo Bảo Mật & Đánh Giá Sử Dụng AI — ke_hoach_hoc_tap_173820_n19

- **Đề tài:** Hệ thống Quản lý Tiến độ Project Môn KTPMUD (CS-8: `ke_hoach_hoc_tap`)
- **Mã nhóm:** `173820_n19`
- **Thành viên thực hiện (MSSV):** `202414324`, `202414288`
- **Ngày lập báo cáo:** `2026-12-07` (Tuần 14)

---

## Phần 1. Rà Soát Bảo Mật Hệ Thống

### 1.1. Kiểm soát truy vấn cơ sở dữ liệu (SQL Injection)
- **Hiện trạng mã nguồn (`server.js`, `db.js`):**
  - Toàn bộ **`93`** câu lệnh truy vấn SQL trong `server.js` đều sử dụng **Prepared Statement** (`db.prepare(...).run/get/all(...)`) với tham số ràng buộc (`?`).
  - Kết quả rà soát tự động cho thấy **`0`** câu lệnh nối chuỗi SQL trực tiếp (`string concatenation`), giúp ngăn chặn hiệu quả tấn công SQL Injection trên tất cả các API đăng nhập, quản lý người dùng, lớp học, nhóm, Kanban, báo cáo và sản phẩm demo.

### 1.2. Bảo mật tải tệp lên (File Upload Security)
- **Kiểm soát tại Backend (`server.js` – Multer):**
  - Giới hạn phần mở rộng tệp cho phép (whitelist): `.docx`, `.doc`, `.pptx`, `.ppt`, `.pdf`, `.xlsx`, `.xls`, `.zip`, `.rar`; từ chối các tệp thực thi hoặc mã nguồn nguy hiểm (`.exe`, `.sh`, `.js`, `.html`).
  - Có kiểm soát giới hạn kích thước tệp (`fileSize` limit) và lưu tên tệp chuẩn hóa trong thư mục riêng `/uploads`.
- **Kiểm soát xem trực tiếp trên trình duyệt (`data.js`):**
  - Nội dung tệp Word (`.docx`) được chuyển đổi sang HTML thông qua `mammoth.js`; tệp Excel (`.xlsx`) qua `SheetJS`; tệp PDF qua `Blob URL` hoặc khung `iframe` cô lập.

### 1.3. Phòng chống Cross-Site Scripting (XSS)
- **Hiện trạng (`demo.html`, `data.js`):**
  - Các trường nhập liệu tự do từ người dùng (tên tệp, nội dung trao đổi hai chiều trong `demo_comments`, link Demo/GitHub, ghi chú phiên bản) đều đi qua hàm mã hóa ký tự HTML (`escapeHtml` / `escapeHtmlSafe`) trước khi chèn vào DOM, tránh thực thi mã JavaScript độc hại khi hiển thị chéo giữa tài khoản sinh viên và giảng viên.

### 1.4. Xác thực, Quản lý phiên & Phân quyền
- **Đăng nhập & Google OAuth (`/api/auth/google`):**
  - Tách phiên làm việc độc lập theo từng tab trình duyệt bằng `sessionStorage` thay vì dùng chung `localStorage`, tránh xung đột phiên khi kiểm thử nhiều vai trò trên cùng máy.
  - Khi giảng viên xóa tài khoản trên hệ thống, hàm đồng bộ `syncFromSQLite()` và `DB.session()` tự động phát hiện và thu hồi phiên đăng nhập ngay lập tức, ngăn người dùng đã bị xóa tiếp tục truy cập dữ liệu.
- **Tuân thủ Zero PII & Bí mật hệ thống:**
  - Không lưu file `.env`, khóa API hay mật khẩu thật trong kho nộp bài.
  - Dữ liệu mẫu và tài liệu nộp bài công khai chỉ sử dụng MSSV (`202414324`, `202414288`) và dữ liệu giả lập (synthetic).

### 1.5. Hạn chế bảo mật hiện tại & Hướng khắc phục
1. **Mật khẩu tài khoản nội bộ:** Hiện tại mật khẩu mặc định cho tài khoản kiểm thử nội bộ (`123456`) chưa được băm bằng `bcrypt`/`scrypt` ở backend; cần bổ sung băm mật khẩu trước khi đưa vào vận hành thực tế ngoài phạm vi môn học.
2. **Xác thực Token API phía Server:** Một số endpoint CRUD hiện đang dựa trên kiểm tra vai trò ở tầng giao diện và đồng bộ SQLite; cần bổ sung middleware xác thực JWT / Signed Session Cookie ở tầng Express để chặn gọi API trái quyền trực tiếp qua công cụ ngoài.

---

## Phần 2. Đánh Giá Sử Dụng Công Cụ AI Trong Dự Án

### 2.1. Phạm vi & Công cụ AI đã sử dụng
- **Công cụ:** Trợ lý lập trình AI (tích hợp trong IDE) hỗ trợ trong quá trình phát triển và hoàn thiện sản phẩm.
- **Các hạng mục có sự hỗ trợ của AI:**
  1. Gợi ý cấu trúc API Express (`server.js`), lược đồ SQLite (`db.js`) và hàm xử lý đồng bộ phía client (`data.js`).
  2. Hỗ trợ viết logic đối chiếu danh sách Excel với tài khoản Google chờ duyệt (`users.html`) và chức năng xem trước tài liệu trực tiếp (`data.js`).
  3. Hỗ trợ sinh khung kiểm thử tự động (`tests/run_tests.js`) và rà soát lỗi cú pháp trước khi commit.

### 2.2. Quy trình kiểm chứng kết quả do AI tạo ra
Nhóm không sử dụng nguyên văn mã nguồn do AI sinh ra mà áp dụng quy trình kiểm chứng 3 bước:
1. **Kiểm tra cú pháp & chạy thử cục bộ:** Dùng `node -c` kiểm tra từng module JS và `node tests/run_tests.js` để xác minh 10/10 kịch bản nghiệp vụ hoạt động đúng trên SQLite cô lập.
2. **Kiểm thử luồng thực tế trên trình duyệt:** Tự chạy thử với 3 vai trò (Giảng viên, Nhóm trưởng, Sinh viên) trên môi trường triển khai Render để phát hiện và sửa các lỗi thực tế mà AI có thể bỏ sót (ví dụ: lỗi mất khung sidebar ở `demo.html`, lỗi tự khớp chính mình ở `dashboard.html`, lỗi ẩn nút chữ khi bỏ icon).
3. **Kiểm soát tuân thủ & Zero PII:** Tự rà soát toàn bộ tệp trước khi mở Pull Request và chạy `python scripts/validate_submission.py`.

### 2.3. Đánh giá hiệu quả & Bài học rút ra
- **Điểm mạnh:** Giúp tăng tốc đáng kể khâu dựng giao diện lặp lại, viết câu lệnh SQL chuẩn tham số hóa và phát hiện nhanh nguyên nhân lỗi bất đồng bộ dữ liệu giữa `localStorage` và SQLite.
- **Rủi ro đã gặp & khắc phục:** AI đôi khi gợi ý thay đổi cấu trúc DOM chưa đồng nhất với các trang có sẵn (như thiếu `#app` ở `demo.html`) hoặc sinh câu lệnh PowerShell cần tinh chỉnh lại. Nhóm luôn đối chiếu lại với cấu trúc chung của dự án và chạy kiểm thử xác nhận sau mỗi lần chỉnh sửa.
