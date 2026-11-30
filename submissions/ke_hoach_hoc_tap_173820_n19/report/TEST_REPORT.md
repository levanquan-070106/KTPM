# Báo Cáo Kiểm Thử (Test Report v1) — ke_hoach_hoc_tap_173820_n19

- **Đề tài:** Hệ thống Quản lý Tiến độ Project Môn KTPMUD (CS-8: `ke_hoach_hoc_tap`)
- **Mã nhóm:** `173820_n19`
- **Thành viên thực hiện (MSSV):** `202414324`, `202414288`
- **Ngày lập báo cáo:** `2026-11-30` (Tuần 13)
- **Phiên bản:** v1.0

---

## 1. Mục tiêu & Phạm vi kiểm thử

Kiểm thử toàn bộ tính đúng đắn, tính ổn định và tính toàn vẹn dữ liệu của hệ thống Quản lý Tiến độ Project Môn KTPMUD sau khi hoàn thiện MVP và bổ sung các luồng nghiệp vụ trọng yếu:
1. Phân tích tĩnh cú pháp JavaScript Backend (`db.js`, `server.js`) và Frontend (`data.js`, `layout.js`, 17 trang `.html`).
2. Khởi tạo và toàn vẹn lược đồ cơ sở dữ liệu SQLite (`11` bảng).
3. Xác thực Google OAuth, đối chiếu họ tên tiếng Việt chuẩn hóa, Import danh sách Excel (bao gồm dòng chưa điền email) và tự động ghép tài khoản chờ duyệt.
4. Quy trình Kanban Board, nộp & chấm báo cáo tuần kèm file đính kèm.
5. Tính năng theo dõi **Sản phẩm Demo** và trao đổi phản hồi 2 chiều giữa Giảng viên và Nhóm.
6. Tuân thủ quy định đóng gói và bảo mật thông tin cá nhân (Zero PII).

---

## 2. Môi trường & Công cụ kiểm thử

- **Runtime:** Node.js (`node:sqlite` built-in)
- **Hệ điều hành:** Windows 11
- **Cơ sở dữ liệu kiểm thử:** SQLite cô lập (`tests/test_temp.sqlite`, tự động dọn dẹp sau khi chạy)
- **Bộ test tự động:** `tests/run_tests.js` (chạy bằng lệnh `node tests/run_tests.js`)

---

## 3. Kết quả kiểm thử tự động (10/10 PASS)

| Mã TC | Nhóm chức năng | Mô tả kịch bản kiểm thử | Kết quả | Thời gian |
|:---:|---|---|---:|---:|
| `TC-01` | Static Analysis | Kiểm tra cú pháp các module JavaScript (`db.js`, `server.js`, `data.js`, `layout.js`) bằng `node -c` | **PASS** | 378ms |
| `TC-02` | Frontend UI | Trích xuất và kiểm tra cú pháp toàn bộ script nhúng trong 17 trang `.html` bằng `vm.Script` | **PASS** | 326ms |
| `TC-03` | Database | Khởi tạo đầy đủ 11 bảng SQLite (`users`, `classes`, `groups`, `group_members`, `tasks`, `reports`, `products`, `grades`, `demos`, `demo_comments`, `meta`) | **PASS** | 18ms |
| `TC-04` | Authentication | Chuẩn hóa và đối chiếu họ tên tiếng Việt không phụ thuộc dấu và thứ tự từ | **PASS** | 2ms |
| `TC-05` | Excel Import & Google Auth | Import sinh viên chưa điền email (`@noemail.local`) vào lớp và tự động gộp với tài khoản Google chờ duyệt, đồng thời ghi nhận `last_login` | **PASS** | 12ms |
| `TC-06` | Kanban & Progress | Tạo nhóm, gán thành viên, tạo công việc Kanban và chuyển trạng thái `todo` → `done` | **PASS** | 5ms |
| `TC-07` | Reports & Grading | Nộp báo cáo tuần kèm metadata file đính kèm và chấm điểm/nhận xét | **PASS** | 5ms |
| `TC-08` | Demo 2-Way Feedback | Gắn link Demo (`pending`), Giảng viên yêu cầu sửa (`need_fix`), Nhóm báo đã sửa xong (`updated`) và lưu lịch sử trao đổi | **PASS** | 7ms |
| `TC-09` | Security & Integrity | Xóa tài khoản người dùng và kiểm tra dọn dẹp liên kết `group_members` | **PASS** | 2ms |
| `TC-10` | Compliance | Kiểm tra cấu trúc gói nộp bài `submissions/ke_hoach_hoc_tap_173820_n19/` và schema `submission.json` | **PASS** | 9ms |

**Tổng kết chạy kiểm thử:** `10 passed, 0 failed (Total: 10)` — Tỷ lệ đạt **100%**.

---

## 4. Các lỗi đã phát hiện & khắc phục trong quá trình kiểm thử

1. **Lỗi thiếu khung điều hướng bên trái ở trang `demo.html`:**
   - *Nguyên nhân:* Sử dụng cấu trúc mount chưa khớp `#app` của `layout.js`.
   - *Khắc phục:* Chuẩn hóa sang `<div id="app"></div>` giúp hiển thị đồng bộ thanh bên và thanh lớp học trên cùng.
2. **Lỗi bỏ qua sinh viên chưa có email khi Import Excel (`users.html`):**
   - *Nguyên nhân:* Bộ lọc cũ loại bỏ toàn bộ dòng không có `@gmail.com`.
   - *Khắc phục:* Cho phép import sinh viên chưa điền email vào lớp với định danh tạm nội bộ và tự động đối chiếu, gộp với danh sách chờ khi cập nhật lại file Excel hoặc khi sinh viên đăng nhập Google.
3. **Lỗi tự khớp chính mình khi gửi MSSV tại màn hình chờ (`dashboard.html`):**
   - *Nguyên nhân:* Hàm tìm kiếm không loại trừ `user.id` hiện tại.
   - *Khắc phục:* Lọc `u.id !== user.id` và ưu tiên khớp tài khoản đã được phân lớp.
4. **Lỗi mất chữ nút Thông báo sau khi tối giản giao diện bỏ icon (`layout.js`):**
   - *Khắc phục:* Bổ sung nhãn chữ `Thông báo` rõ ràng và ẩn các khung chứa icon trống trong `style.css`.

---

## 5. Kết luận & Kế hoạch Tuần 14

- Phiên bản hệ thống hiện tại đạt trạng thái ổn định với 10/10 kịch bản kiểm thử tự động thành công.
- **Kế hoạch Tuần 14 (đến 07/12):** Thực hiện rà soát bảo mật (XSS, SQL Injection, kiểm soát phiên đăng nhập, phân quyền API) và hoàn thiện báo cáo bảo mật & đánh giá sử dụng AI trong thư mục `report/`.
