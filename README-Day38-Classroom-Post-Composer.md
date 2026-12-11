# Day38 – Classroom Post Composer UI

## Mục tiêu

Làm lại phần tạo bài đăng và đính kèm học liệu theo mô hình bảng tin lớp học, lấy cảm hứng từ Google Classroom nhưng giữ nguyên nghiệp vụ/API hiện có của Kdocument.

## Luồng mới

1. Giảng viên mở **Chia sẻ với lớp học**.
2. Nhập tiêu đề và nội dung bài đăng.
3. Chọn học liệu đã có bằng **Chọn từ kho PDF**, hoặc đưa file mới vào danh sách chờ bằng **Tải PDF mới**.
4. File mới chỉ được upload khi bấm **Đăng bài**. Phạm vi mặc định là `PRIVATE`; giảng viên có thể chọn `PUBLIC` trước khi bắt đầu upload.
5. Hệ thống upload PDF, gọi xử lý RAG và chỉ tạo bài đăng khi các PDF mới đạt `READY`.
6. Bài đăng lưu thành công sẽ liên kết các PDF đã chọn. Không tạo bản sao khi chọn file có sẵn trong kho.

## Xử lý lỗi / hủy

- Nếu upload thành công nhưng xử lý RAG thất bại, mã tài liệu đã lưu được giữ trong trạng thái soạn để lần bấm đăng tiếp theo có thể thử xử lý lại, không upload trùng.
- Nếu tài liệu đã lưu nhưng người dùng hủy bài đăng hoặc bỏ tệp, PDF vẫn còn trong kho; hộp xác nhận giải thích rõ điều này.
- File mới chưa bấm đăng thì chỉ nằm ở trình duyệt, hủy trình soạn không tạo tài liệu rác trong kho.

## Phạm vi thay đổi

- Chỉ thay `frontend/src/pages/ClassPostsPanel.tsx` và `frontend/src/pages/ClassPostsPanel.css`.
- Không thay API, backend, database, quyền truy cập, RAG pipeline hoặc cấu trúc bảng.
- Giữ nguyên chức năng bình luận, chỉnh sửa/xóa bài đăng, mở PDF và Hỏi AI.
- Giữ giới hạn 10 học liệu/bài đăng và 200 MB/PDF.

## Cài đặt

Từ thư mục gốc project:

```powershell
Expand-Archive `
  -Path "$HOME\Downloads\Day38-Classroom-Post-Composer-Patch.zip" `
  -DestinationPath "." `
  -Force

node .\scripts\day38-classroom-post-composer-test.cjs
cd .\frontend
npm run build
```

Không cần migration database. Nên giữ bản sao hai file cũ trước khi giải nén nếu muốn rollback nhanh.

## Kiểm tra thủ công

1. Tạo bài đăng chỉ có văn bản.
2. Chọn một PDF có sẵn trong kho, đăng bài và kiểm tra không phát sinh bản sao.
3. Chọn PDF mới, đóng trình soạn trước khi đăng: không được tạo bản ghi tài liệu.
4. Chọn PDF mới và đăng: kiểm tra upload → RAG `READY` → bài đăng có đính kèm.
5. Thử `PRIVATE`: sinh viên trong lớp đọc được, ngoài lớp bị từ chối.
6. Thử `PUBLIC`: tài liệu xuất hiện trong thư viện chung.
7. Giả lập lỗi xử lý RAG rồi bấm đăng lại: không được upload trùng PDF.
8. Kiểm tra bình luận, chỉnh sửa/xóa bài đăng, Đọc PDF và Hỏi AI.
