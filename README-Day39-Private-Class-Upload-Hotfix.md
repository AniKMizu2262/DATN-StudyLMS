# Day39 — Private Classroom Upload Hotfix

## Lỗi được xử lý

Day38 cho phép giảng viên chọn `PRIVATE` (chỉ lớp này) khi tải PDF mới trong trình soạn bài đăng. Backend cũ vẫn còn điều kiện `visibility !== "PUBLIC"` trong `document.controller.js`, trả về lỗi `Học liệu đăng lớp phải công khai` và từ chối upload.

Bản hotfix đồng bộ backend với quy tắc Day36/Day37:

- Upload PDF trong lớp cho phép `PUBLIC` hoặc `PRIVATE`.
- Giảng viên chỉ upload/chia sẻ trong lớp mình phụ trách và môn mình được phân công.
- Bài đăng/học liệu lớp chấp nhận PDF PRIVATE đã duyệt và READY theo quyền của giảng viên.
- Sinh viên chỉ đọc PRIVATE nếu đã ghi danh đúng lớp mà PDF được chia sẻ qua `class_materials` hoặc `class_posts`.
- RAG theo lớp xác thực đúng lớp, đúng thành viên/giảng viên; thư viện chung vẫn chỉ PUBLIC.
- ADMIN giữ nguyên ngữ cảnh AI cũ.

## File trong patch

- `backend/src/controllers/document.controller.js` — upload và quyền đọc PDF PRIVATE.
- `backend/src/controllers/classMaterials.controller.js` — thêm/list học liệu PRIVATE trong lớp.
- `backend/src/controllers/classPosts.controller.js` — đính kèm PRIVATE trong bài đăng.
- `backend/src/routes/document.routes.js` — giữ visibility trong thông tin đóng góp.
- `backend/src/services/ragAccess.service.js` — bản Day37 có kiểm tra class context.

Không có migration, không sửa dữ liệu, không xóa file, chunks hoặc embeddings. Không thay frontend Day38.

## Cài đặt an toàn

1. Đứng ở thư mục gốc project và kiểm tra `git status --short`.
2. Sao lưu đúng 5 file backend bên trên.
3. Giải nén ZIP vào thư mục gốc project, cho phép ghi đè.
4. Chạy:

   ```powershell
   node .\scripts\day39-private-class-upload-hotfix-test.cjs
   ```

5. Khởi động lại backend hoàn toàn (dừng tiến trình Node cũ rồi chạy lại `npm run dev`). Không chỉ refresh trình duyệt.
6. Kiểm thử upload PRIVATE → RAG READY → đăng bài → tài khoản sinh viên trong lớp mở được → tài khoản ngoài lớp bị từ chối.

Không cần chạy migration database.

## Kiểm thử giới hạn

Script đi kèm kiểm tra cú pháp, các điều kiện backend và mock quyền truy cập. Đây không thay thế kiểm thử upload thật, MySQL integration hoặc kiểm thử trình duyệt.
