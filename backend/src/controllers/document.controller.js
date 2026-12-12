const pool = require("../config/database");
const fs = require("fs/promises");
const path = require("path");

// =============================================================
// KDOCUMENT | QUẢN LÝ TÀI LIỆU
// Day20: Rà soát quyền truy cập, dữ liệu đầu vào và xử lý file.
// Giữ nguyên tên API và cấu trúc JSON để tránh ảnh hưởng frontend.
// =============================================================

// =============================================================
// [A] HÀM HỖ TRỢ
// =============================================================

// Chỉ chấp nhận ID là số nguyên dương hệ thập phân.
// Không chấp nhận 0x10, 1e3, số âm, số thập phân hoặc khoảng trắng.
const getDocumentId = (req) => {
    const rawId = req.params?.id;

    if (typeof rawId !== "string" || !/^[1-9]\d*$/.test(rawId)) {
        return null;
    }

    const id = Number(rawId);
    return Number.isSafeInteger(id) ? id : null;
};

// Kiểm tra quyền quản lý tài liệu.
// - ADMIN: chỉ quản lý tài liệu dùng chung (subject_id = NULL).
// - TEACHER: chỉ quản lý tài liệu thuộc môn được phân công.
// - STUDENT: không có quyền quản lý.
const checkDocumentPermission = async (document, user, db = pool) => {
    if (!user) return false;

    if (document.subject_id === null) {
        return user.role === "ADMIN";
    }

    // ADMIN chỉ quản lý tài liệu môn do chính mình đăng qua lớp học.
    if (user.role === "ADMIN") {
        return document.uploaded_role === "ADMIN" &&
            Number(document.uploaded_by) === Number(user.userId);
    }
    if (user.role !== "TEACHER") return false;

    const [rows] = await db.query(
        `SELECT subject_id
         FROM subject_teachers
         WHERE subject_id = ? AND teacher_id = ?`,
        [document.subject_id, user.userId]
    );

    return rows.length > 0;
};

// Tài liệu PRIVATE chỉ được sinh viên đọc khi đã được chia sẻ
// vào lớp mà chính sinh viên đó đang tham gia. Việc chia sẻ được
// ghi nhận qua class_materials hoặc tệp đính kèm class_posts.
const isStudentClassDocument = async (document, user, db = pool) => {
    const userId = Number(user?.userId);
    const documentId = Number(document?.document_id);
    const subjectId = Number(document?.subject_id);

    if (
        user?.role !== "STUDENT" ||
        !Number.isSafeInteger(userId) || userId <= 0 ||
        !Number.isSafeInteger(documentId) || documentId <= 0 ||
        !Number.isSafeInteger(subjectId) || subjectId <= 0
    ) {
        return false;
    }

    const [rows] = await db.query(
        `SELECT 1
         FROM class_enrollments ce
         INNER JOIN classes c
            ON c.class_id = ce.class_id
           AND c.subject_id = ?
         WHERE ce.student_id = ?
           AND (
             EXISTS (
               SELECT 1
               FROM class_materials cm
               WHERE cm.class_id = c.class_id
                 AND cm.document_id = ?
             )
             OR EXISTS (
               SELECT 1
               FROM class_posts p
               INNER JOIN class_post_documents pd
                 ON pd.post_id = p.post_id
               WHERE p.class_id = c.class_id
                 AND pd.document_id = ?
             )
           )
         LIMIT 1`,
        [subjectId, userId, documentId, documentId]
    );

    return rows.length > 0;
};

// Điều kiện đọc tài liệu:
// - PUBLIC + READY + APPROVED: toàn hệ thống được đọc.
// - PRIVATE + READY + APPROVED: sinh viên phải là thành viên
//   của ít nhất một lớp đã được chia sẻ tài liệu đó.
// - Teacher/Admin tiếp tục theo quyền quản lý hiện có.
const canReadDocument = async (document, user, db = pool) => {
    if (document.deleted_at != null) return false;

    if (
        document.visibility === "PUBLIC" &&
        document.status === "READY" &&
        document.review_status === "APPROVED"
    ) {
        return true;
    }

    if (
        document.visibility === "PRIVATE" &&
        document.status === "READY" &&
        document.review_status === "APPROVED" &&
        await isStudentClassDocument(document, user, db)
    ) {
        return true;
    }

    return checkDocumentPermission(document, user, db);
};

// =============================================================
// [B] DANH SÁCH TÀI LIỆU
// =============================================================

// [01] GET /api/documents/pending
// Lấy danh sách tài liệu đang chờ kiểm duyệt.
const getPendingDocuments = async (req, res) => {
    try {
        // Phòng trường hợp middleware xác thực chưa chạy.
        if (!req.user) {
            return res.status(401).json({
                success: false,
                message: "Vui lòng đăng nhập"
            });
        }

        let sql = `
            SELECT d.document_id, d.subject_id, s.subject_code,
                   s.subject_name, d.title, d.file_type, d.file_size,
                   d.document_type, d.source_type, d.status,
                   d.review_status, d.created_at, d.uploaded_role, d.contribution_note,
                   d.visibility, d.uploaded_by,
                   u.full_name AS uploader_name
            FROM documents d
            LEFT JOIN subjects s ON d.subject_id = s.subject_id
            LEFT JOIN users u ON d.uploaded_by = u.user_id
            WHERE d.review_status = 'PENDING'
              AND d.deleted_at IS NULL
        `;

        const params = [];

        if (req.user.role === "TEACHER") {
            // Giảng viên chỉ thấy tài liệu của môn mình phụ trách.
            sql += `
                AND d.subject_id IN (
                    SELECT subject_id
                    FROM subject_teachers
                    WHERE teacher_id = ?
                )`;
            params.push(req.user.userId);

        } else if (req.user.role === "ADMIN") {
            // Admin chỉ kiểm duyệt tài liệu dùng chung.
            sql += " AND d.subject_id IS NULL";

        } else {
            return res.status(403).json({
                success: false,
                message: "Bạn không có quyền xem danh sách này"
            });
        }

        sql += " ORDER BY d.created_at DESC";

        const [rows] = await pool.query(sql, params);

        return res.status(200).json({
            success: true,
            message: "Lấy danh sách tài liệu chờ duyệt thành công",
            data: rows
        });

    } catch (error) {
        console.error("Get pending documents error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Không thể lấy danh sách tài liệu chờ duyệt"
        });
    }
};

// [02] GET /api/documents/public
// Danh sách tài liệu công khai toàn hệ thống.
const getPublicDocuments = async (req, res) => {
    try {
        const [rows] = await pool.query(`
            SELECT d.document_id, d.subject_id, s.subject_code,
                   s.subject_name, d.title, d.file_type, d.file_size,
                   d.document_type, d.source_type, d.uploaded_role, d.created_at
            FROM documents d
            LEFT JOIN subjects s ON d.subject_id = s.subject_id
            WHERE d.visibility = 'PUBLIC'
              AND d.status = 'READY'
              AND d.review_status = 'APPROVED'
              AND d.deleted_at IS NULL
            ORDER BY d.created_at DESC
        `);

        return res.status(200).json({
            success: true,
            message: "Lấy danh sách tài liệu công khai thành công",
            data: rows
        });

    } catch (error) {
        console.error("Get public documents error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Không thể lấy danh sách tài liệu công khai"
        });
    }
};

// =============================================================
// [C] KIỂM DUYỆT TÀI LIỆU
// =============================================================

// [03] PATCH /api/documents/:id/approve
const approveDocument = async (req, res) => {
    try {
        const documentId = getDocumentId(req);

        if (!documentId) {
            return res.status(400).json({
                success: false,
                message: "Mã tài liệu không hợp lệ"
            });
        }

        const [rows] = await pool.query(
            `SELECT document_id, subject_id, uploaded_by, uploaded_role,
                    visibility, review_status
             FROM documents
             WHERE document_id = ? AND deleted_at IS NULL`,
            [documentId]
        );

        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Không tìm thấy tài liệu"
            });
        }

        // Kiểm tra quyền trước khi cập nhật.
        if (!(await checkDocumentPermission(rows[0], req.user))) {
            return res.status(403).json({
                success: false,
                message: "Bạn không có quyền duyệt tài liệu này"
            });
        }

        if (rows[0].review_status !== "PENDING") {
            return res.status(409).json({
                success: false,
                message: "Tài liệu không còn ở trạng thái chờ duyệt"
            });
        }

        // Người kiểm duyệt quyết định phạm vi sau khi xem đóng góp.
        // PRIVATE chỉ có ý nghĩa với tài liệu gắn môn học để có thể
        // được giảng viên chia sẻ vào lớp; tài liệu dùng chung phải PUBLIC.
        const requestedVisibility = req.body?.visibility;
        if (
            requestedVisibility !== undefined &&
            !["PUBLIC", "PRIVATE"].includes(requestedVisibility)
        ) {
            return res.status(400).json({
                success: false,
                message: "Phạm vi công khai không hợp lệ"
            });
        }

        const visibility = requestedVisibility ||
            (rows[0].uploaded_role === "STUDENT"
                ? (rows[0].subject_id == null ? "PUBLIC" : "PRIVATE")
                : rows[0].visibility);

        if (visibility === "PRIVATE" && rows[0].subject_id == null) {
            return res.status(400).json({
                success: false,
                message: "Tài liệu dùng chung phải được công khai toàn hệ thống"
            });
        }

        // Phê duyệt và phạm vi truy cập được cập nhật cùng một lần.
        // Trạng thái RAG vẫn độc lập với quyết định kiểm duyệt.
        const [result] = await pool.query(
            `UPDATE documents
             SET visibility = ?,
                 review_status = 'APPROVED',
                 reviewed_by = ?,
                 reviewed_at = CURRENT_TIMESTAMP,
                 rejection_reason = NULL
             WHERE document_id = ?
               AND review_status = 'PENDING'
               AND deleted_at IS NULL`,
            [visibility, req.user.userId, documentId]
        );

        if (!result.affectedRows) {
            return res.status(409).json({
                success: false,
                message: "Tài liệu đã được xử lý hoặc bị xóa"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Duyệt tài liệu thành công"
        });

    } catch (error) {
        console.error("Approve document error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Không thể duyệt tài liệu"
        });
    }
};

// [04] PATCH /api/documents/:id/reject
const rejectDocument = async (req, res) => {
    try {
        const documentId = getDocumentId(req);
        const rejectionReason = req.body?.rejection_reason;

        if (!documentId) {
            return res.status(400).json({
                success: false,
                message: "Mã tài liệu không hợp lệ"
            });
        }

        if (
            typeof rejectionReason !== "string" ||
            !rejectionReason.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Vui lòng nhập lý do từ chối"
            });
        }

        const [rows] = await pool.query(
            `SELECT document_id, subject_id, review_status
             FROM documents
             WHERE document_id = ? AND deleted_at IS NULL`,
            [documentId]
        );

        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Không tìm thấy tài liệu"
            });
        }

        if (!(await checkDocumentPermission(rows[0], req.user))) {
            return res.status(403).json({
                success: false,
                message: "Bạn không có quyền từ chối tài liệu này"
            });
        }

        if (rows[0].review_status !== "PENDING") {
            return res.status(409).json({
                success: false,
                message: "Tài liệu không còn ở trạng thái chờ duyệt"
            });
        }

        const [result] = await pool.query(
            `UPDATE documents
             SET review_status = 'REJECTED',
                 reviewed_by = ?,
                 reviewed_at = CURRENT_TIMESTAMP,
                 rejection_reason = ?
             WHERE document_id = ?
               AND review_status = 'PENDING'
               AND deleted_at IS NULL`,
            [
                req.user.userId,
                rejectionReason.trim(),
                documentId
            ]
        );

        if (!result.affectedRows) {
            return res.status(409).json({
                success: false,
                message: "Tài liệu đã được xử lý hoặc bị xóa"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Từ chối tài liệu thành công"
        });

    } catch (error) {
        console.error("Reject document error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Không thể từ chối tài liệu"
        });
    }
};

// =============================================================
// [D] UPLOAD / XEM / DOWNLOAD PDF
// =============================================================

// [05] POST /api/documents/upload

const uploadDocument = async (req, res) => {
    // Biến đánh dấu INSERT đã thành công.
    // Khi DB đã lưu document_id, không xóa file PDF dù gửi response lỗi.
    let savedToDb = false;

    const removeUploadedFile = async () => {
        if (!savedToDb && req.file?.path) {
            await fs.unlink(req.file.path).catch(() => {});
        }
    };

    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "Vui lòng chọn file PDF để tải lên"
            });
        }

        // Multer có thể đã lưu file trước khi controller được gọi.
        if (!req.user) {
            await removeUploadedFile();

            return res.status(401).json({
                success: false,
                message: "Vui lòng đăng nhập"
            });
        }

        const {
            title,
            subject_id,
            class_id,
            contribution_note,
            visibility: requestedVisibility = "PUBLIC",
            document_type = "OTHER",
            source_type = "SUPPLEMENTARY"
        } = req.body || {};

        if (
            typeof title !== "string" ||
            !title.trim() ||
            title.trim().length > 255
        ) {
            await removeUploadedFile();

            return res.status(400).json({
                success: false,
                message: "Tiêu đề không hợp lệ hoặc vượt quá 255 ký tự"
            });
        }

        // Không truyền subject_id nghĩa là chưa xác định môn học.
        // Nếu upload vào lớp, subject_id sẽ được lấy từ DB.
        let subjectId =
            subject_id === undefined || subject_id === ""
                ? null
                : Number(subject_id);

        if (
            subjectId !== null &&
            (!Number.isSafeInteger(subjectId) || subjectId <= 0)
        ) {
            await removeUploadedFile();

            return res.status(400).json({
                success: false,
                message: "Mã môn học không hợp lệ"
            });
        }

        const role = req.user.role;
        const student = role === "STUDENT";

        // Sinh viên luôn gửi đóng góp ở trạng thái PRIVATE.
        // Phạm vi cuối cùng do người kiểm duyệt quyết định.
        const visibility = student ? "PRIVATE" : requestedVisibility;

        const deny = async (code, message) => {
            await removeUploadedFile();
            return res.status(code).json({
                success: false,
                message
            });
        };

        // Xác định upload trực tiếp vào lớp.
        const inClass = class_id !== undefined && class_id !== "";

        if (!["ADMIN", "TEACHER", "STUDENT"].includes(role)) {
            return deny(403, "Bạn không có quyền upload tài liệu");
        }

        // Chỉ tài liệu dùng chung mới bắt buộc PUBLIC.
        // Tài liệu upload vào lớp được phép PRIVATE.
        if (
            !student &&
            !inClass &&
            subjectId === null &&
            visibility !== "PUBLIC"
        ) {
            return deny(
                400,
                "Tài liệu dùng chung phải được công khai toàn hệ thống"
            );
        }

        // Môn học của lớp được lấy từ DB, không tin subject_id từ client.
        if (inClass) {
            if (student) {
                return deny(
                    403,
                    "Sinh viên chỉ được gửi đóng góp vào thư viện"
                );
            }

            if (
                !/^[1-9]\d*$/.test(String(class_id)) ||
                !Number.isSafeInteger(Number(class_id))
            ) {
                return deny(400, "ID lớp không hợp lệ");
            }

            const [classes] = await pool.query(
                `SELECT class_id, subject_id, status
                 FROM classes
                 WHERE class_id = ?`,
                [Number(class_id)]
            );

            if (!classes.length) {
                return deny(404, "Không tìm thấy lớp");
            }

            if (classes[0].status !== "ACTIVE") {
                return deny(409, "Lớp đã lưu trữ");
            }

            if (
                subjectId !== null &&
                subjectId !== Number(classes[0].subject_id)
            ) {
                return deny(400, "Môn học không khớp với lớp");
            }

            // Lấy subject_id chính xác từ lớp trong DB.
            subjectId = Number(classes[0].subject_id);

            if (!["PUBLIC", "PRIVATE"].includes(visibility)) {
                return deny(
                    400,
                    "Phạm vi chia sẻ tài liệu không hợp lệ"
                );
            }

            // Giảng viên phải được phân công phụ trách lớp.
            if (role === "TEACHER") {
                const [assigned] = await pool.query(
                    `SELECT 1
                     FROM class_teachers
                     WHERE class_id = ? AND teacher_id = ?`,
                    [Number(class_id), req.user.userId]
                );

                if (!assigned.length) {
                    return deny(403, "Bạn không phụ trách lớp này");
                }
            }
        }

        // ADMIN chỉ được upload tài liệu dùng chung hoặc tài liệu lớp
        // mà ADMIN có quyền quản lý theo quy tắc hiện tại.
        if (role === "ADMIN" && subjectId !== null && !inClass) {
            return deny(
                403,
                "ADMIN chỉ upload tài liệu dùng chung hoặc tài liệu của lớp đang quản lý"
            );
        }

        // Giảng viên phải phụ trách môn học.
        if (role === "TEACHER") {
            if (subjectId === null) {
                return deny(403, "Giảng viên phải chọn môn phụ trách");
            }

            const [assigned] = await pool.query(
                `SELECT 1
                 FROM subject_teachers
                 WHERE subject_id = ? AND teacher_id = ?`,
                [subjectId, req.user.userId]
            );

            if (!assigned.length) {
                return deny(403, "Bạn không phụ trách môn này");
            }
        }

        if (req.file.size > 200 * 1024 * 1024) {
            return deny(400, "PDF tối đa 200 MB");
        }

        if (student) {
            // Sinh viên không được tự quyết định phạm vi công khai.
            if (source_type !== "SUPPLEMENTARY") {
                return deny(
                    400,
                    "Đóng góp của sinh viên phải là học liệu bổ sung"
                );
            }

            if (subjectId !== null) {
                // Sinh viên chỉ được đóng góp vào môn học thuộc lớp
                // mà chính tài khoản hiện tại đã tham gia.
                // Không tin subject_id do client gửi lên.
                const [enrollments] = await pool.query(
                    `SELECT 1
                     FROM class_enrollments ce
                     INNER JOIN classes c
                       ON c.class_id = ce.class_id
                     WHERE ce.student_id = ?
                       AND c.subject_id = ?
                     LIMIT 1`,
                    [req.user.userId, subjectId]
                );

                if (!enrollments.length) {
                    return deny(
                        403,
                        "Bạn chỉ được đóng góp tài liệu cho môn học thuộc lớp đã tham gia"
                    );
                }

                const [subjects] = await pool.query(
                    `SELECT s.subject_id
                     FROM subjects s
                     WHERE s.subject_id = ?
                       AND EXISTS (
                           SELECT 1
                           FROM subject_teachers st
                           JOIN users u
                             ON u.user_id = st.teacher_id
                           WHERE st.subject_id = s.subject_id
                             AND u.role = 'TEACHER'
                             AND u.status = 'ACTIVE'
                             AND u.is_active = 1
                       )`,
                    [subjectId]
                );

                if (!subjects.length) {
                    return deny(
                        400,
                        "Môn học không tồn tại hoặc chưa có giảng viên kiểm duyệt"
                    );
                }
            }
        }

        if (
            contribution_note !== undefined &&
            (
                typeof contribution_note !== "string" ||
                contribution_note.trim().length > 2000
            )
        ) {
            return deny(
                400,
                "Ghi chú nguồn tài liệu tối đa 2000 ký tự"
            );
        }

        // DAY32 LIBRARY CATEGORY:
        // Tài liệu theo môn kế thừa lĩnh vực của môn học.
        let libraryCategory = null;

        if (
            req.body?.category_id !== undefined &&
            req.body.category_id !== "" &&
            req.body.category_id !== null
        ) {
            if (subjectId !== null) {
                return deny(
                    400,
                    "Tài liệu theo môn kế thừa lĩnh vực của môn học"
                );
            }

            try {
                libraryCategory = await require(
                    "../services/libraryCategory.service"
                ).categoryId(req.body.category_id);
            } catch (error) {
                if (error.statusCode) {
                    return deny(error.statusCode, error.message);
                }

                throw error;
            }
        }

        const reviewStatus = student ? "PENDING" : "APPROVED";
        const reviewerId = student ? null : req.user.userId;

        // Kiểm tra thông tin phân loại.
        const validVisibility = ["PUBLIC", "PRIVATE"];

        const validDocumentTypes = [
            "LECTURE",
            "REFERENCE",
            "QUESTION_BANK",
            "EXAM",
            "OTHER"
        ];

        const validSourceTypes = [
            "OFFICIAL",
            "SUPPLEMENTARY"
        ];

        if (
            !validVisibility.includes(visibility) ||
            !validDocumentTypes.includes(document_type) ||
            !validSourceTypes.includes(source_type)
        ) {
            return deny(
                400,
                "Thông tin phân loại tài liệu không hợp lệ"
            );
        }

        // Lưu metadata tài liệu vào DB.
        const [result] = await pool.query(
            `INSERT INTO documents (
                subject_id, uploaded_by, title, file_key, file_type,
                file_size, visibility, document_type, source_type,
                uploaded_role, contribution_note, review_status,
                reviewed_by, reviewed_at, category_id
            ) VALUES (
                ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                IF(? IS NULL, NULL, CURRENT_TIMESTAMP), ?
            )`,
            [
                subjectId,
                req.user.userId,
                title.trim(),
                req.file.filename,
                req.file.mimetype,
                req.file.size,
                visibility,
                document_type,
                source_type,
                role,
                student ? (contribution_note?.trim() || null) : null,
                reviewStatus,
                reviewerId,
                reviewerId,
                libraryCategory
            ]
        );

        // DB đã lưu thành công, không xóa file vật lý nữa.
        savedToDb = true;

        return res.status(201).json({
            success: true,
            message: "Upload tài liệu thành công",
            data: {
                document_id: result.insertId,
                title: title.trim(),
                subject_id: subjectId,
                file_type: req.file.mimetype,
                file_size: req.file.size,
                visibility,
                document_type,
                source_type,
                status: "PENDING",
                review_status: reviewStatus
            }
        });

    } catch (error) {
        await removeUploadedFile();

        console.error("Upload document error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Không thể upload tài liệu"
        });
    }
};


// [06] GET /api/documents/:id
const getDocumentDetails = async (req, res) => {
    try {
        const documentId = getDocumentId(req);

        if (!documentId) {
            return res.status(400).json({
                success: false,
                message: "Mã tài liệu không hợp lệ"
            });
        }

        const [rows] = await pool.query(
            `SELECT d.document_id, d.subject_id, s.subject_code,
                    s.subject_name, d.uploaded_by, d.uploaded_role,
                    u.full_name AS uploader_name,
                    d.title, d.file_type, d.file_size, d.visibility,
                    d.document_type, d.source_type,
                    d.status, d.review_status,
                    d.reviewed_by, d.reviewed_at, d.rejection_reason,
                    d.created_at, d.updated_at
             FROM documents d
             LEFT JOIN subjects s ON d.subject_id = s.subject_id
             LEFT JOIN users u ON d.uploaded_by = u.user_id
             WHERE d.document_id = ?
               AND d.deleted_at IS NULL`,
            [documentId]
        );

        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Không tìm thấy tài liệu"
            });
        }

        // PRIVATE chỉ được đọc bởi thành viên của lớp đã chia sẻ;
        // tài liệu chưa duyệt/chưa READY chỉ người quản lý được xem.
        if (!(await canReadDocument(rows[0], req.user))) {
            return res.status(403).json({
                success: false,
                message: "Bạn không có quyền xem tài liệu này"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Lấy thông tin tài liệu thành công",
            data: rows[0]
        });

    } catch (error) {
        console.error("Get document details error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Không thể lấy thông tin tài liệu"
        });
    }
};

// [07] GET /api/documents/:id/download
const downloadDocument = async (req, res) => {
    try {
        const documentId = getDocumentId(req);

        if (!documentId) {
            return res.status(400).json({
                success: false,
                message: "Mã tài liệu không hợp lệ"
            });
        }

        const [rows] = await pool.query(
            `SELECT document_id, subject_id, uploaded_by, uploaded_role, title, file_key,
                    file_type, visibility, status, review_status
             FROM documents
             WHERE document_id = ?
               AND deleted_at IS NULL`,
            [documentId]
        );

        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Không tìm thấy tài liệu"
            });
        }

        const document = rows[0];

        if (!(await canReadDocument(document, req.user))) {
            return res.status(403).json({
                success: false,
                message: "Bạn không có quyền tải tài liệu này"
            });
        }

        // Không được sử dụng file_key bất kỳ để truy cập file hệ thống.
        // Chỉ chấp nhận tên file PDF hợp lệ do hệ thống lưu.
       
// ======================================================
// DAY26 - FIX FILE_KEY CÓ THƯ MỤC CON
//
// Cho phép:
//   document.pdf
//   test/admin-approval-001.pdf
//   subjects/course-01/document.pdf
//
// Từ chối:
//   ../secret.pdf
//   test/../../secret.pdf
//   C:\Windows\file.pdf
//   /etc/passwd
//
// Không bỏ kiểm tra an toàn đường dẫn.
// ======================================================

if (
    typeof document.file_key !== "string" ||
    !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\.pdf$/i.test(
        document.file_key
    )
) {
    return res.status(500).json({
        success: false,
        message: "Thông tin file tài liệu không hợp lệ"
    });
}


        const storagePath = path.resolve(
            __dirname,
            "../../uploads/documents"
        );

        const pdfPath = path.join(
            storagePath,
            document.file_key
        );

        // Kiểm tra file có tồn tại trước khi gửi về client.
        try {
            await fs.access(pdfPath);
        } catch (error) {
            if (error.code === "ENOENT") {
                return res.status(404).json({
                    success: false,
                    message: "Không tìm thấy file PDF trên máy chủ"
                });
            }

            throw error;
        }

        // Dùng tiêu đề tài liệu làm tên file khi tải xuống.
        // Không sử dụng trực tiếp tên gốc từ phía người dùng làm đường dẫn.
        const safeTitle = path
            .basename(document.title)
            .replace(/\.pdf$/i, "");

        const downloadName = `${safeTitle || "tai-lieu"}.pdf`;

        return res.download(
            pdfPath,
            downloadName,
            (error) => {
                if (error) {
                    console.error(
                        "Download document error:",
                        error.message
                    );

                    // Không gửi JSON nếu header đã được gửi.
                    if (!res.headersSent) {
                        res.status(500).json({
                            success: false,
                            message: "Không thể tải file PDF"
                        });
                    }
                }
            }
        );

    } catch (error) {
        console.error("Download document error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Không thể tải file PDF"
        });
    }
};

// =============================================================
// [E] CẬP NHẬT METADATA
// =============================================================

// [08] PATCH /api/documents/:id
const updateDocument = async (req, res) => {
    try {
        const documentId = getDocumentId(req);

        if (!documentId) {
            return res.status(400).json({
                success: false,
                message: "Mã tài liệu không hợp lệ"
            });
        }

        // Chỉ cho phép cập nhật 4 trường metadata.
        // Không nhận status, review_status, uploaded_by,
        // subject_id hoặc file_key từ request.
        const allowedValues = {
            title: null,
            visibility: ["PUBLIC", "PRIVATE"],
            document_type: [
                "LECTURE",
                "REFERENCE",
                "QUESTION_BANK",
                "EXAM",
                "OTHER"
            ],
            source_type: ["OFFICIAL", "SUPPLEMENTARY"]
        };

        const body = req.body;

        if (
            !body ||
            typeof body !== "object" ||
            Array.isArray(body) ||
            !Object.keys(body).length
        ) {
            return res.status(400).json({
                success: false,
                message: "Vui lòng nhập thông tin cần cập nhật"
            });
        }

        const changes = {};

        // Kiểm tra từng trường từ request.
        // Không đưa tên cột SQL tùy ý từ người dùng vào câu UPDATE.
        for (const [field, value] of Object.entries(body)) {
            if (!Object.hasOwn(allowedValues, field)) {
                return res.status(400).json({
                    success: false,
                    message: `Không được phép cập nhật trường ${field}`
                });
            }

            if (field === "title") {
                if (
                    typeof value !== "string" ||
                    !value.trim() ||
                    value.trim().length > 255
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "Tiêu đề tài liệu không hợp lệ"
                    });
                }

                changes[field] = value.trim();

            } else {
                if (!allowedValues[field].includes(value)) {
                    return res.status(400).json({
                        success: false,
                        message: `Giá trị ${field} không hợp lệ`
                    });
                }

                changes[field] = value;
            }
        }

        const [rows] = await pool.query(
            `SELECT document_id, subject_id, uploaded_by, uploaded_role, title, visibility,
                    document_type, source_type
             FROM documents
             WHERE document_id = ?
               AND deleted_at IS NULL`,
            [documentId]
        );

        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Không tìm thấy tài liệu"
            });
        }

        if (!(await checkDocumentPermission(rows[0], req.user))) {
            return res.status(403).json({
                success: false,
                message: "Bạn không có quyền cập nhật tài liệu này"
            });
        }

        if (changes.visibility === "PRIVATE" && rows[0].subject_id == null) {
            return res.status(400).json({
                success: false,
                message: "Tài liệu dùng chung phải được công khai toàn hệ thống"
            });
        }

        const updateParts = [];
        const params = [];

        // Chỉ cập nhật những trường thật sự thay đổi.
        for (const [field, value] of Object.entries(changes)) {
            if (rows[0][field] !== value) {
                updateParts.push(`${field} = ?`);
                params.push(value);
            }
        }

        if (!updateParts.length) {
            return res.status(200).json({
                success: true,
                message: "Thông tin tài liệu không có thay đổi"
            });
        }

        // Metadata do người quản lý sửa không thay đổi kết quả kiểm duyệt.
        // Tài liệu PENDING/REJECTED vẫn không được công khai.

        params.push(documentId);

        const [result] = await pool.query(
            `UPDATE documents
             SET ${updateParts.join(", ")}
             WHERE document_id = ?
               AND deleted_at IS NULL`,
            params
        );

        if (!result.affectedRows) {
            return res.status(409).json({
                success: false,
                message: "Tài liệu đã bị xóa hoặc thay đổi"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Cập nhật tài liệu thành công"
        });

    } catch (error) {
        console.error("Update document error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Không thể cập nhật tài liệu"
        });
    }
};

// =============================================================
// [F] XÓA TÀI LIỆU VÀ KHÔI PHỤC
// =============================================================

// Chỉ xóa file nằm trong thư mục lưu trữ, không đi theo symlink của thư mục con.
async function unlinkStoredFile(root, relativeName) {
    try {
        const rootReal = await fs.realpath(root);
        const target = path.join(rootReal, relativeName);
        const parent = await fs.realpath(path.dirname(target));
        const relative = path.relative(rootReal, parent);
        if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
            throw new Error("Đường dẫn file nằm ngoài kho lưu trữ");
        }
        await fs.unlink(path.join(parent, path.basename(target)));
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
    }
}

async function removeRejectedFiles(fileKey) {
    if (typeof fileKey !== "string" || !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\.pdf$/i.test(fileKey)) {
        return "Tên file không hợp lệ; cần kiểm tra file lưu trữ thủ công.";
    }
    const targets = [[path.resolve(__dirname, "../../uploads/documents"), fileKey]];
    // Cache nguồn chỉ hỗ trợ file_key không có thư mục con.
    if (!fileKey.includes("/")) {
        const cacheDir = path.resolve(__dirname, "../../storage/rag-previews");
        targets.push([cacheDir, fileKey.replace(/\.pdf$/i, ".json")]);
        targets.push([cacheDir, fileKey.replace(/\.pdf$/i, ".text.json")]);
    }
    let failed = false;
    for (const [root, name] of targets) {
        try { await unlinkStoredFile(root, name); }
        catch (error) {
            failed = true;
            console.warn("[DOCUMENT DELETE] Không dọn được file:", name, error.message);
        }
    }
    return failed ? "Đã xóa dữ liệu trong hệ thống nhưng còn file trên ổ đĩa cần dọn thủ công." : null;
}

// [09] DELETE /api/documents/:id
// APPROVED: xóa mềm; REJECTED: xóa vĩnh viễn khi người quản lý xác nhận.
// PENDING: phải xử lý kiểm duyệt trước; không tự xóa ngay khi từ chối.
const deleteDocument = async (req, res) => {
    let connection;
    let committed = false;
    try {
        const documentId = getDocumentId(req);
        if (!documentId) return res.status(400).json({ success: false, message: "Mã tài liệu không hợp lệ" });
        connection = await pool.getConnection();
        await connection.beginTransaction();
        const [rows] = await connection.query(
            `SELECT document_id, subject_id, uploaded_by, uploaded_role, file_key,
                    review_status, status, deleted_at
             FROM documents WHERE document_id = ? FOR UPDATE`, [documentId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Không tìm thấy tài liệu" });
        const doc = rows[0];
        if (!(await checkDocumentPermission(doc, req.user, connection))) {
            return res.status(403).json({ success: false, message: "Bạn không có quyền xóa tài liệu này" });
        }
        if (doc.review_status !== "APPROVED" && doc.review_status !== "REJECTED") {
            return res.status(409).json({ success: false, message: "Hãy kiểm duyệt tài liệu trước khi xóa" });
        }
        if (doc.status === "PROCESSING") {
            return res.status(409).json({ success: false, message: "Tài liệu đang xử lý AI; hãy chờ hoàn tất trước khi xóa" });
        }
        if (doc.review_status === "APPROVED") {
            if (doc.deleted_at != null) return res.status(409).json({ success: false, message: "Tài liệu đã nằm trong thùng rác" });
            await connection.query(`UPDATE documents SET deleted_at = CURRENT_TIMESTAMP
                WHERE document_id = ? AND review_status = 'APPROVED' AND deleted_at IS NULL`, [documentId]);
            await connection.commit(); committed = true;
            return res.status(200).json({ success: true, message: "Đã chuyển tài liệu vào thùng rác", data: { document_id: documentId, deletion_mode: "SOFT" } });
        }

        // Không xóa file vật lý nếu tài liệu khác còn dùng cùng file_key.
        const [shared] = await connection.query(
            `SELECT document_id FROM documents WHERE file_key = ? AND document_id <> ? LIMIT 1`,
            [doc.file_key, documentId]
        );
        // Dọn các bảng con đã được sử dụng trong source hiện tại.
        // Không vô hiệu hóa khóa ngoại: nếu còn ràng buộc khác, rollback toàn bộ.
        await connection.query(`DELETE e FROM rag_embeddings e INNER JOIN rag_chunks c ON c.chunk_id = e.chunk_id WHERE c.document_id = ?`, [documentId]);
        await connection.query(`DELETE FROM rag_chunks WHERE document_id = ?`, [documentId]);
        await connection.query(`DELETE FROM document_annotation_drafts WHERE document_id = ?`, [documentId]);
        await connection.query(`DELETE FROM class_post_documents WHERE document_id = ?`, [documentId]);
        await connection.query(`DELETE FROM class_materials WHERE document_id = ?`, [documentId]);
        const [result] = await connection.query(`DELETE FROM documents WHERE document_id = ? AND review_status = 'REJECTED'`, [documentId]);
        if (result.affectedRows !== 1) throw new Error("Trạng thái tài liệu đã thay đổi");
        await connection.commit(); committed = true;
        // Chỉ dọn file sau commit. Nếu DB lỗi, file gốc vẫn còn nguyên.
        const warning = shared.length ? "File PDF đang được tài liệu khác sử dụng nên được giữ lại." : await removeRejectedFiles(doc.file_key);
        return res.status(200).json({ success: true, message: "Đã xóa vĩnh viễn tài liệu", data: { document_id: documentId, deletion_mode: "PERMANENT", cleanup_warning: warning } });
    } catch (error) {
        console.error("[DOCUMENT DELETE]", error.message);
        if (error.code === "ER_ROW_IS_REFERENCED_2" || error.errno === 1451) {
            return res.status(409).json({ success: false, message: "Tài liệu còn liên kết dữ liệu cần kiểm tra; chưa xóa file hoặc dữ liệu" });
        }
        return res.status(500).json({ success: false, message: "Không thể xóa tài liệu" });
    } finally {
        if (connection) {
            if (!committed) await connection.rollback().catch(error => console.error("[DOCUMENT DELETE] Rollback:", error.message));
            connection.release();
        }
    }
};

// [10] PATCH /api/documents/:id/restore
const restoreDocument = async (req, res) => {
    try {
        const documentId = getDocumentId(req);

        if (!documentId) {
            return res.status(400).json({
                success: false,
                message: "Mã tài liệu không hợp lệ"
            });
        }

        // Chỉ tìm tài liệu đã xóa mềm.
        const [rows] = await pool.query(
            `SELECT document_id, subject_id, uploaded_by, uploaded_role, review_status
             FROM documents
             WHERE document_id = ?
               AND deleted_at IS NOT NULL`,
            [documentId]
        );

        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Không tìm thấy tài liệu đã xóa"
            });
        }

        if (!(await checkDocumentPermission(rows[0], req.user))) {
            return res.status(403).json({
                success: false,
                message: "Bạn không có quyền khôi phục tài liệu này"
            });
        }

        if (rows[0].review_status === "REJECTED") {
            return res.status(409).json({ success: false, message: "Tài liệu đã bị từ chối; chỉ có thể xóa vĩnh viễn" });
        }

        // Khôi phục trạng thái kiểm duyệt đã có; không tự duyệt tài liệu.
        const [result] = await pool.query(
            `UPDATE documents
             SET deleted_at = NULL
             WHERE document_id = ?
               AND deleted_at IS NOT NULL
               AND review_status <> 'REJECTED'`,
            [documentId]
        );

        if (!result.affectedRows) {
            return res.status(409).json({
                success: false,
                message: "Trạng thái tài liệu đã thay đổi"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Khôi phục tài liệu thành công",
            data: {
                document_id: documentId
            }
        });

    } catch (error) {
        console.error("Restore document error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Không thể khôi phục tài liệu"
        });
    }
};

// =============================================================
// [G] EXPORT CONTROLLER
// =============================================================

// Giữ nguyên tên export vì document.routes.js đang sử dụng chúng.
module.exports = {
    canReadDocument, // Dùng chung quyền đọc cho ghi chú PDF.
    getPendingDocuments,
    getPublicDocuments,
    approveDocument,
    rejectDocument,
    uploadDocument,
    getDocumentDetails,
    downloadDocument,
    updateDocument,
    deleteDocument,
    restoreDocument
};