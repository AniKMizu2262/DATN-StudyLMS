# Day37 – AI theo lớp cho STUDENT và TEACHER

## Mục tiêu

- STUDENT và TEACHER có thể chọn `Thư viện công khai` hoặc một lớp mà tài khoản thực sự tham gia/phụ trách.
- Trong thư viện công khai: chỉ liệt kê và hỏi đáp tài liệu `PUBLIC`, `APPROVED`, `READY`.
- Trong ngữ cảnh lớp: liệt kê tài liệu `PRIVATE` được chia sẻ trực tiếp qua `class_materials` hoặc `class_posts/class_post_documents`, cộng tài liệu `PUBLIC` cùng môn và tài liệu dùng chung.
- ADMIN giữ nguyên giao diện AI và cơ chế truy cập hiện tại.
- Mỗi lượt RAG vẫn chọn một tài liệu gốc như trước; patch này không biến RAG thành truy xuất tổng hợp nhiều PDF cùng lúc.

## Thay đổi chính

### Backend

- Thêm `GET /api/rag/documents` để trả danh sách học liệu theo thư viện công khai hoặc `class_id`.
- Ràng buộc lớp theo JWT:
  - STUDENT: phải có trong `class_enrollments`.
  - TEACHER: phải có trong `class_teachers` và còn phụ trách môn qua `subject_teachers`.
- `checkDocumentRagAccess(documentId, user, classId)` kiểm tra lại phạm vi tại thời điểm hỏi AI và đọc nguồn trích dẫn.
- Public-library scope không cho STUDENT/TEACHER hỏi tài liệu PRIVATE.
- Class scope chỉ cho hỏi tài liệu PRIVATE đã được gắn vào đúng lớp; public doc phải cùng môn lớp hoặc là tài liệu dùng chung.
- Lưu `class_id` vào `chat_sessions`; không cho tiếp tục phiên chat trong một lớp khác.
- Trích dẫn ghi lại phạm vi `PUBLIC` hoặc `CLASS`; endpoint nguồn xác thực lại đúng phạm vi.
- Tăng giới hạn multipart field từ 4 lên 5 để hỗ trợ `class_id`/`scope` khi đính kèm PDF.

### Frontend

- STUDENT/TEACHER có bộ chọn `Không gian học liệu`: `Thư viện công khai` hoặc lớp thuộc tài khoản.
- Khi chọn lớp, danh sách môn/tài liệu cập nhật theo phạm vi lớp.
- Nút `Hỏi AI` từ tài liệu/bài đăng trong lớp truyền cả `document_id` và `class_id`.
- Chuyển lớp sẽ bắt đầu ngữ cảnh hội thoại mới.
- ADMIN không hiển thị bộ chọn lớp; giữ nguyên trải nghiệm cũ.

## Cài đặt

1. Tạo nhánh làm việc từ source đã áp dụng Day36 và kiểm tra `git status` trước khi giải nén.
2. Sao lưu database.
3. Chạy migration **một lần** trên đúng database:

   `database/migrations/day37_ai_class_context.sql`

   Migration thêm `chat_sessions.class_id` và index. Không xóa hoặc sửa tài liệu, chunk hay embedding.
4. Giải nén patch vào thư mục gốc project, cho phép ghi đè đúng các file có trong ZIP.
5. Chạy kiểm tra mock:

   `node .\scripts\day37-ai-class-context-test.cjs`

6. Build frontend:

   `cd frontend; npm run build`

7. Khởi động lại backend và frontend.

## Kiểm thử thủ công bắt buộc

1. STUDENT A đã ghi danh lớp X; STUDENT B không thuộc lớp X.
2. Gắn một PDF PRIVATE vào lớp X qua học liệu lớp hoặc bài đăng.
3. A chọn lớp X trong AI: PDF PRIVATE phải xuất hiện và hỏi được.
4. B không được thấy PDF đó trong thư viện công khai, không thể hỏi bằng cách tự gửi document ID hoặc class ID.
5. A chuyển sang `Thư viện công khai`: PDF PRIVATE phải biến mất và API RAG phải từ chối nếu gửi document ID cũ.
6. Đổi PDF sang PUBLIC: tài liệu xuất hiện trong thư viện chung; các sinh viên có thể hỏi.
7. TEACHER chỉ thấy lớp được gán trong `class_teachers` và `subject_teachers`; thử lớp không phụ trách phải bị từ chối.
8. ADMIN xác nhận giao diện AI và cách chọn học liệu vẫn như trước.
9. Mở citation của câu trả lời trong lớp: nguồn phải mở được khi còn quyền; gỡ tài liệu khỏi lớp hoặc rời lớp thì quyền phải bị thu hồi.

## Giới hạn kiểm chứng

- Test script là mock regression, không thay thế MySQL integration test.
- Chưa chạy `npm run build` trên máy project thực và chưa kiểm thử trình duyệt trong môi trường người dùng.
- Chưa thay đổi thuật toán embedding, chunking hoặc LLM; không cần nạp lại model hay rebuild embedding.
- Chat AI hiện tại vẫn xử lý một tài liệu được chọn cho mỗi lượt hỏi. Muốn AI tự tổng hợp đồng thời nhiều PDF trong lớp là một thay đổi RAG riêng, chưa nằm trong phạm vi này.
