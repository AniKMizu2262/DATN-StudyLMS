-- Chạy một lần trên schema Kdocument sau khi sao lưu.
CREATE TABLE document_categories (
  category_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  PRIMARY KEY (category_id),
  UNIQUE KEY uq_document_category_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE subjects ADD COLUMN category_id INT UNSIGNED NULL,
  ADD CONSTRAINT fk_subject_library_category FOREIGN KEY (category_id)
    REFERENCES document_categories(category_id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE documents ADD COLUMN category_id INT UNSIGNED NULL,
  ADD CONSTRAINT fk_document_library_category FOREIGN KEY (category_id)
    REFERENCES document_categories(category_id) ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO document_categories (name) VALUES
('Công nghệ thông tin'), ('Kinh tế và quản trị'), ('Ngoại ngữ'),
('Kỹ thuật và công nghệ'), ('Khoa học cơ bản'), ('Kiến thức dùng chung');
