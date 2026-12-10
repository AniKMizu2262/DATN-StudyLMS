-- Day37: Lưu phạm vi lớp học của mỗi phiên AI.
-- Chạy một lần trên database hiện tại sau khi backup.
-- NULL nghĩa là phiên ở thư viện công khai (hoặc AI ADMIN hiện tại).
ALTER TABLE chat_sessions
    ADD COLUMN class_id INT UNSIGNED NULL AFTER subject_id,
    ADD INDEX idx_chat_sessions_class (class_id);
