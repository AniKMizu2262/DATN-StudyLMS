-- Chỉ dùng khi cần rollback Day37 và đã xác nhận không cần giữ context lớp của các phiên AI mới.
ALTER TABLE chat_sessions
    DROP INDEX idx_chat_sessions_class,
    DROP COLUMN class_id;
