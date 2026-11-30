-- Kdocument LMS | Day23
-- Personal PDF annotations
-- One annotation bundle per user and document.

CREATE TABLE IF NOT EXISTS document_annotation_drafts (
    user_id BIGINT UNSIGNED NOT NULL,
    document_id BIGINT UNSIGNED NOT NULL,

    annotations_json LONGTEXT NOT NULL,

    updated_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (user_id, document_id),

    CONSTRAINT chk_annotation_drafts_json
        CHECK (JSON_VALID(annotations_json))
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4;
