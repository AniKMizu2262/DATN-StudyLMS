-- Kdocument Day30: Bài đăng học liệu và bình luận.
-- Chạy trên database Kdocument. Không thay đổi bảng học liệu hiện có.
CREATE TABLE IF NOT EXISTS class_posts (
    post_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    class_id INT UNSIGNED NOT NULL,
    created_by INT UNSIGNED NOT NULL,
    title VARCHAR(255) NOT NULL,
    content TEXT DEFAULT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (post_id),
    KEY idx_class_posts_feed (class_id, created_at, post_id),
    KEY idx_class_posts_author (created_by),
    CONSTRAINT fk_class_post_class FOREIGN KEY (class_id)
        REFERENCES classes (class_id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_class_post_author FOREIGN KEY (created_by)
        REFERENCES users (user_id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_class_post_title CHECK (CHAR_LENGTH(TRIM(title)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS class_post_documents (
    post_id INT UNSIGNED NOT NULL,
    document_id INT UNSIGNED NOT NULL,
    PRIMARY KEY (post_id, document_id),
    KEY idx_class_post_document (document_id),
    CONSTRAINT fk_class_post_document_post FOREIGN KEY (post_id)
        REFERENCES class_posts (post_id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_class_post_document_document FOREIGN KEY (document_id)
        REFERENCES documents (document_id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS class_post_comments (
    comment_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    post_id INT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    content VARCHAR(2000) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (comment_id),
    KEY idx_class_post_comments_feed (post_id, created_at, comment_id),
    KEY idx_class_post_comments_author (user_id),
    CONSTRAINT fk_class_post_comment_post FOREIGN KEY (post_id)
        REFERENCES class_posts (post_id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_class_post_comment_user FOREIGN KEY (user_id)
        REFERENCES users (user_id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_class_post_comment_content CHECK (CHAR_LENGTH(TRIM(content)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
