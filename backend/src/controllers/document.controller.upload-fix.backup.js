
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
        // Nếu người dùng chưa xác thực thì xóa file vừa upload.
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

        // Không truyền subject_id nghĩa là tài liệu dùng chung.
        // Chỉ ADMIN mới có quyền upload loại tài liệu này.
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
        // Sinh viên chỉ gửi đóng góp chờ duyệt; phạm vi cuối cùng
        // do giảng viên phụ trách hoặc ADMIN quyết định khi duyệt.
        const visibility = student ? "PRIVATE" : requestedVisibility;
        const deny = async (code, message) => {
            await removeUploadedFile();
            return res.status(code).json({ success: false, message });
        };
        if (!student && subjectId === null && visibility !== "PUBLIC") {
            return deny(400, "Tài liệu dùng chung phải được công khai toàn hệ thống");
        }
        if (!["ADMIN", "TEACHER", "STUDENT"].includes(role)) {
            return deny(403, "Bạn không có quyền upload tài liệu");
        }
        // Môn của lớp lấy từ DB, không tin subject_id do client cung cấp.
        const inClass = class_id !== undefined && class_id !== "";
        if (inClass) {
            if (student) return deny(403, "Sinh viên chỉ được gửi đóng góp vào thư viện");
            if (!/^[1-9]\d*$/.test(String(class_id)) || !Number.isSafeInteger(Number(class_id))) {
                return deny(400, "ID lớp không hợp lệ");
            }
            const [classes] = await pool.query(
                "SELECT class_id, subject_id, status FROM classes WHERE class_id = ?",
                [Number(class_id)]
            );
            if (!classes.length) return deny(404, "Không tìm thấy lớp");
            if (classes[0].status !== "ACTIVE") return deny(409, "Lớp đã lưu trữ");
            if (subjectId !== null && subjectId !== Number(classes[0].subject_id)) {
                return deny(400, "Môn học không khớp với lớp");
            }
            subjectId = Number(classes[0].subject_id);
            if (!["PUBLIC", "PRIVATE"].includes(visibility)) {
                return deny(400, "Phạm vi chia sẻ tài liệu không hợp lệ");
            }
            if (role === "TEACHER") {
                const [assigned] = await pool.query(
                    "SELECT 1 FROM class_teachers WHERE class_id = ? AND teacher_id = ?",
                    [Number(class_id), req.user.userId]
                );
                if (!assigned.length) return deny(403, "Bạn không phụ trách lớp này");
            }
        }
        if (role === "ADMIN" && subjectId !== null && !inClass) {
            return deny(403, "ADMIN chỉ upload tài liệu dùng chung hoặc tài liệu của lớp đang quản lý");
        }
        if (role === "TEACHER") {
            if (subjectId === null) return deny(403, "Giảng viên phải chọn môn phụ trách");
            const [assigned] = await pool.query(
                "SELECT 1 FROM subject_teachers WHERE subject_id = ? AND teacher_id = ?",
                [subjectId, req.user.userId]
            );
            if (!assigned.length) return deny(403, "Bạn không phụ trách môn này");
        }
        if (req.file.size > 200 * 1024 * 1024) return deny(400, "PDF tối đa 200 MB");
        if (student) {
            // Sinh viên không được tự quyết định phạm vi công khai.
            // Máy chủ luôn giữ đóng góp ở PRIVATE trong lúc chờ kiểm duyệt.
            if (source_type !== "SUPPLEMENTARY") {
                return deny(400, "Đóng góp của sinh viên phải là học liệu bổ sung");
            }
            if (subjectId !== null) {
                const [subjects] = await pool.query(
                    `SELECT s.subject_id FROM subjects s
                     WHERE s.subject_id = ? AND EXISTS (
                       SELECT 1 FROM subject_teachers st JOIN users u ON u.user_id = st.teacher_id
                       WHERE st.subject_id = s.subject_id AND u.role = 'TEACHER'
                         AND u.status = 'ACTIVE' AND u.is_active = 1
                     )`, [subjectId]
                );
                if (!subjects.length) return deny(400, "Môn học không tồn tại hoặc chưa có giảng viên kiểm duyệt");
            }
        }
        if (contribution_note !== undefined &&
            (typeof contribution_note !== "string" || contribution_note.trim().length > 2000)) {
            return deny(400, "Ghi chú nguồn tài liệu tối đa 2000 ký tự");
        }
        // DAY32 LIBRARY CATEGORY: tài liệu theo môn kế thừa lĩnh vực của môn.
        let libraryCategory = null;
        if (req.body?.category_id !== undefined && req.body.category_id !== "" && req.body.category_id !== null) {
            if (subjectId !== null) return deny(400, "Tài liệu theo môn kế thừa lĩnh vực của môn học");
            try { libraryCategory = await require("../services/libraryCategory.service").categoryId(req.body.category_id); }
            catch (error) { if (error.statusCode) return deny(error.statusCode, error.message); throw error; }
        }
        const reviewStatus = student ? "PENDING" : "APPROVED";
        const reviewerId = student ? null : req.user.userId;

        // -------------------------------
        // KIỂM TRA THÔNG TIN PHÂN LOẠI
        // -------------------------------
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
            await removeUploadedFile();

            return res.status(400).json({
                success: false,
                message: "Thông tin phân loại tài liệu không hợp lệ"
            });
        }

        // File được lưu bởi middleware upload.
        // DB quản lý metadata và dùng file_key để tìm file vật lý.
        //
        // Các giá trị mặc định của DB:
        // status = PENDING
        // review_status phụ thuộc vai trò đã xác thực, không lấy từ client.
        // deleted_at = NULL
        const [result] = await pool.query(
            `INSERT INTO documents (
                subject_id, uploaded_by, title, file_key, file_type,
                file_size, visibility, document_type, source_type,
                uploaded_role, contribution_note, review_status, reviewed_by, reviewed_at, category_id
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, IF(? IS NULL, NULL, CURRENT_TIMESTAMP), ?)`,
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

        // Từ đây DB đã lưu thành công.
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
