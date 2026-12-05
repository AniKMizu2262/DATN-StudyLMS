-- Chạy một lần trên DB hiện có. Không tự duyệt hoặc phân loại lại dữ liệu cũ.
ALTER TABLE documents
  ADD COLUMN uploaded_role ENUM('ADMIN','TEACHER','STUDENT') NULL DEFAULT NULL,
  ADD COLUMN contribution_note VARCHAR(2000) NULL DEFAULT NULL;
