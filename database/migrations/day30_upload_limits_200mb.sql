-- MySQL 8.0. Backup before running. Select the Kdocument schema first.
-- Run once, after stopping the backend. Existing files and grades are preserved.
-- If any statement fails, stop and inspect SHOW CREATE TABLE before retrying.
ALTER TABLE class_assignment_attachments
    DROP CHECK chk_assignment_attachment_size,
    MODIFY COLUMN file_data LONGBLOB NOT NULL,
    ADD CONSTRAINT chk_assignment_attachment_size_200mb
        CHECK (file_size BETWEEN 1 AND 209715200);

ALTER TABLE class_assignment_submissions
    DROP CHECK chk_submission_file,
    DROP CHECK chk_submission_content,
    MODIFY COLUMN file_data LONGBLOB NULL,
    ADD CONSTRAINT chk_submission_file_200mb CHECK (
        (original_name IS NULL AND file_size IS NULL AND file_data IS NULL)
        OR (original_name IS NOT NULL AND file_size IS NOT NULL AND file_data IS NOT NULL
            AND file_size BETWEEN 1 AND 209715200)
    ),
    ADD CONSTRAINT chk_submission_content_200mb CHECK (
        COALESCE(CHAR_LENGTH(TRIM(answer_text)), 0) > 0 OR file_data IS NOT NULL
    );

ALTER TABLE class_assignment_submission_files
    DROP CHECK chk_submission_extra_file_size,
    MODIFY COLUMN file_data LONGBLOB NOT NULL,
    ADD CONSTRAINT chk_submission_extra_file_size_200mb CHECK (
        file_size BETWEEN 1 AND 209715200 AND OCTET_LENGTH(file_data) = file_size
    );

-- This server setting requires administrative privilege. New connections only.
-- If the current GLOBAL value is already >= 268435456, this is unnecessary.
SET PERSIST max_allowed_packet = 268435456;
SELECT @@GLOBAL.max_allowed_packet AS global_packet_bytes;
