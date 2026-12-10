# Day36 — Classroom + Public Digital Library

## Mục tiêu

Tách rõ hai phạm vi sử dụng học liệu:

- **Lớp học:** tài liệu được gắn vào `class_materials` hoặc `class_post_documents`.
- **Thư viện chung:** chỉ tài liệu `PUBLIC`, đã `APPROVED` và `READY`.

Sinh viên không còn trang danh mục môn học. Trang chính của sinh viên là danh sách lớp đã tham gia; thư viện riêng của sinh viên chỉ liệt kê tài liệu công khai.

## Quy tắc truy cập

| Tài liệu | Sinh viên đã tham gia lớp được chia sẻ | Sinh viên ngoài lớp |
|---|---:|---:|
| `PUBLIC + APPROVED + READY` | Được truy cập | Được truy cập |
| `PRIVATE + APPROVED + READY`, đã gắn vào lớp | Được truy cập | Bị từ chối |
| `PRIVATE` chưa gắn vào lớp | Bị từ chối | Bị từ chối |
| Chưa `APPROVED` hoặc chưa `READY` | Bị từ chối | Bị từ chối |

Quyền `PRIVATE` được kiểm tra ở backend cho:
- Chi tiết tài liệu và tải PDF.
- Ghi chú/chú thích PDF.
- Nguồn trích dẫn RAG và lịch sử chat.
- Câu hỏi RAG.

Quan hệ chia sẻ được xác định qua `class_materials` hoặc `class_post_documents`, đồng thời phải khớp môn học của lớp. Lớp lưu trữ vẫn cho thành viên cũ đọc lại; lớp không tự mất quyền chỉ vì trạng thái `ARCHIVED`.

## Quyền quyết định phạm vi

- Giảng viên tải học liệu mới: mặc định `PRIVATE`, có thể chọn `PUBLIC`.
- Khi đăng PDF trực tiếp vào bài đăng lớp: mặc định chỉ chia sẻ trong lớp, có thể chọn công khai toàn hệ thống.
- Giảng viên duyệt đóng góp của sinh viên: chọn `PUBLIC` hoặc `PRIVATE`.
- Đóng góp vào tài liệu dùng chung (không có `subject_id`) phải được công khai; ADMIN duyệt.
- ADMIN có thể chia sẻ tài liệu `PUBLIC` và tài liệu `PRIVATE` do chính ADMIN đăng; không tự động có quyền công khai tài liệu riêng của giảng viên.
- Giảng viên phụ trách môn có thể chia sẻ tài liệu `PRIVATE` của môn vào các lớp mình quản lý.

Tài liệu cũ đang `PUBLIC` được giữ nguyên. Không có thao tác đổi hàng loạt dữ liệu.

## Database

**Không cần migration.** Patch tận dụng các bảng hiện có:
- `classes`
- `class_enrollments`
- `class_materials`
- `class_posts`
- `class_post_documents`
- `subject_teachers`
- `documents`

Không xóa tài liệu, chunk, embedding hoặc cache RAG.

## Cài đặt

1. Tạo nhánh riêng và kiểm tra working tree:
   ```powershell
   cd F:\DATN-LMS_Study
   git status --short
   git switch -c Day36-Classroom-Private-Library
   ```

2. Sao lưu các file sẽ bị ghi đè:
   ```powershell
   $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
   $backup = Join-Path $env:USERPROFILE "Kdocument-Day36-backup-$stamp"
   $files = @(
     "backend\src\controllers\document.controller.js",
     "backend\src\controllers\classMaterials.controller.js",
     "backend\src\controllers\classPosts.controller.js",
     "backend\src\services\ragAccess.service.js",
     "backend\src\routes\document.routes.js",
     "frontend\src\App.tsx",
     "frontend\src\components\layout\AppLayout.tsx",
     "frontend\src\components\RagChat.tsx",
     "frontend\src\pages\StudentLibraryPage.tsx",
     "frontend\src\pages\DocumentsPage.tsx",
     "frontend\src\pages\StudentContributionsPanel.tsx",
     "frontend\src\components\DocumentMetadataEditor.tsx",
     "frontend\src\pages\CourseMaterialsPage.tsx",
     "frontend\src\pages\SubjectDocumentsWidget.tsx",
     "frontend\src\pages\ClassPostsPanel.tsx",
     "frontend\src\pages\ClassPostsPanel.css",
     "frontend\src\pages\RoleDashboard.tsx"
   )
   foreach ($rel in $files) {
     $src = Join-Path (Get-Location) $rel
     if (Test-Path $src) {
       $dest = Join-Path $backup $rel
       New-Item -ItemType Directory -Path (Split-Path $dest) -Force | Out-Null
       Copy-Item -LiteralPath $src -Destination $dest -Force
     }
   }
   Write-Host "Backup: $backup"
   ```

3. Giải nén patch vào thư mục gốc project:
   ```powershell
   Expand-Archive `
     -Path "$HOME\Downloads\Day36-Classroom-Private-Library-Patch.zip" `
     -DestinationPath "." `
     -Force
   ```

4. Chạy kiểm tra mock không cần kết nối MySQL:
   ```powershell
   node .\scripts\day36-classroom-library-access-test.cjs
   ```

5. Kiểm tra build frontend:
   ```powershell
   cd .\frontend
   npm run build
   ```

6. Khởi động lại backend và frontend, sau đó kiểm thử theo checklist bên dưới.

## Checklist kiểm thử thực tế

### STUDENT
1. Menu không còn `Môn học`; trang đầu là `Lớp học của tôi`.
2. `Thư viện tài liệu` chỉ có tài liệu công khai.
3. Sinh viên A thuộc lớp X đọc được tài liệu `PRIVATE` đã gắn vào lớp X.
4. Sinh viên B không thuộc lớp X bị từ chối khi mở cùng `document_id` bằng API, tải PDF, chú thích PDF và hỏi AI.
5. Sinh viên thuộc lớp Y cùng môn nhưng tài liệu không được chia sẻ vào Y vẫn bị từ chối.
6. Tài liệu `PUBLIC` vẫn đọc được dù sinh viên không tham gia lớp tương ứng.
7. Lớp `ARCHIVED` vẫn cho thành viên cũ đọc lại tài liệu đã chia sẻ.

### TEACHER
1. Upload tài liệu môn học mặc định `PRIVATE`.
2. Chuyển sang `PUBLIC` thì tài liệu xuất hiện trong thư viện chung.
3. Tài liệu `PRIVATE` có thể thêm vào lớp bằng `Thêm học liệu` hoặc đính kèm bài đăng.
4. PDF tải trực tiếp trong bài đăng lớp có thể chọn `PRIVATE` hoặc `PUBLIC`.
5. Duyệt đóng góp sinh viên có thể chọn phạm vi công khai.

### ADMIN
1. Không còn thay đổi menu quản trị ngoài phần phân quyền liên quan.
2. Tài liệu dùng chung tiếp tục công khai.
3. ADMIN không thể đặt tài liệu dùng chung thành `PRIVATE`.
4. ADMIN chỉ chia sẻ tài liệu `PRIVATE` do chính ADMIN đăng; tài liệu `PUBLIC` vẫn có thể dùng trong lớp.

## Giới hạn kiểm thử của gói

Gói này đã được kiểm tra cú pháp JavaScript, transpile cú pháp TSX và chạy bộ mock regression. Nó chưa được chạy `npm run build` trên project thực, chưa kết nối MySQL thực và chưa kiểm thử trình duyệt. Cần chạy các bước kiểm thử trên project của ông trước khi commit.

RAG hiện vẫn theo mô hình hội thoại chọn một tài liệu như source hiện tại; patch bổ sung quyền truy cập tài liệu lớp `PRIVATE`, không thay kiến trúc thành truy xuất tổng hợp toàn bộ tài liệu của lớp trong một câu hỏi.
