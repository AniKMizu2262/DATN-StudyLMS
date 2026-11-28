
"use strict";

const express = require("express");
const multer = require("multer");
const pool = require("../config/database");

const verifyToken = require("../middleware/auth.middleware");
const authorizeRoles = require("../middleware/role.middleware");
const upload = require("../config/upload");

const {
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
} = require("../controllers/document.controller");

const {
    searchDocuments
} = require("../controllers/documentSearch.controller");

const {
    processDocumentForRag
} = require("../controllers/documentProcess.controller");

const router = express.Router();

// ======================================================
// KDOCUMENT DAY21 - DOCUMENT ROUTES
//
// GET /api/documents/managed
// GET /api/documents/accessible
//
// Giữ nguyên các API upload, duyệt, tìm kiếm,
// xử lý RAG, tải PDF, sửa và xóa tài liệu.
//
// QUAN TRỌNG:
// Các route cố định phải đặt TRƯỚC GET /:id.
// ======================================================

// ======================================================
// [01] XỬ LÝ UPLOAD PDF
// ======================================================

const handleDocumentUpload = (req, res, next) => {
    upload.single("file")(req, res, (error) => {
        if (!error) {
            return next();
        }

        console.error(
            "[DOCUMENT UPLOAD ERROR]",
            error.message
        );

        if (
            error instanceof multer.MulterError &&
            error.code === "LIMIT_FILE_SIZE"
        ) {
            return res.status(400).json({
                success: false,
                message: "File vượt quá dung lượng tối đa 500 MB"
            });
        }

        if (
            error instanceof multer.MulterError &&
            error.code === "LIMIT_UNEXPECTED_FILE"
        ) {
            return res.status(400).json({
                success: false,
                message: "Chỉ upload một file PDF với trường file"
            });
        }

        return res.status(400).json({
            success: false,
            message: error.message || "Không thể upload file"
        });
    });
};

// ======================================================
// [02] CÁC ROUTE CỐ ĐỊNH
// ======================================================

// Upload PDF.
router.post(
    "/upload",
    verifyToken,
    authorizeRoles("ADMIN", "TEACHER"),
    handleDocumentUpload,
    uploadDocument
);

// Danh sách tài liệu công khai.
router.get(
    "/public",
    verifyToken,
    authorizeRoles("ADMIN", "TEACHER", "STUDENT"),
    getPublicDocuments
);

// Danh sách chờ duyệt.
router.get(
    "/pending",
    verifyToken,
    authorizeRoles("ADMIN", "TEACHER"),
    getPendingDocuments
);

// ======================================================
// [03] DANH SÁCH CHỜ XỬ LÝ RAG
//
// GET /api/documents/processable
// ======================================================

router.get(
    "/processable",
    verifyToken,
    authorizeRoles("ADMIN", "TEACHER"),
    async (req, res) => {
        try {
            const role = req.user?.role;
            const userId = Number(req.user?.userId);

            let rows;

            if (role === "ADMIN") {
                [rows] = await pool.query(
                    `SELECT
                        document_id,
                        title,
                        subject_id,
                        visibility,
                        status,
                        review_status,
                        created_at
                     FROM documents
                     WHERE subject_id IS NULL
                       AND review_status = 'APPROVED'
                       AND status = 'PENDING'
                       AND deleted_at IS NULL
                     ORDER BY created_at DESC,
                              document_id DESC
                     LIMIT 500`
                );
            } else if (
                role === "TEACHER" &&
                Number.isSafeInteger(userId) &&
                userId > 0
            ) {
                [rows] = await pool.query(
                    `SELECT
                        d.document_id,
                        d.title,
                        d.subject_id,
                        d.visibility,
                        d.status,
                        d.review_status,
                        d.created_at
                     FROM documents AS d
                     WHERE d.review_status = 'APPROVED'
                       AND d.status = 'PENDING'
                       AND d.deleted_at IS NULL
                       AND EXISTS (
                           SELECT 1
                           FROM subject_teachers AS st
                           WHERE st.subject_id = d.subject_id
                             AND st.teacher_id = ?
                       )
                     ORDER BY d.created_at DESC,
                              d.document_id DESC
                     LIMIT 500`,
                    [userId]
                );
            } else {
                return res.status(403).json({
                    success: false,
                    message: "Không có quyền xem danh sách"
                });
            }

            return res.status(200).json({
                success: true,
                data: rows
            });
        } catch (error) {
            console.error(
                "[DOCUMENTS PROCESSABLE]",
                error
            );

            return res.status(500).json({
                success: false,
                message: "Không thể tải tài liệu chờ RAG"
            });
        }
    }
);

// ======================================================
// [04] THƯ VIỆN TÀI LIỆU
//
// GET /api/documents/managed
//
// TEACHER:
// Xem tài liệu thuộc môn được phân công.
//
// ADMIN:
// Xem tài liệu dùng chung.
//
// Bao gồm:
// - PENDING
// - APPROVED
// - REJECTED
// - READY
//
// Không trả tài liệu đã xóa mềm.
// ======================================================

router.get(
    "/managed",
    verifyToken,
    authorizeRoles("ADMIN", "TEACHER"),
    async (req, res) => {
        try {
            const role = req.user?.role;
            const userId = Number(req.user?.userId);

            const columns = `
                d.document_id,
                d.subject_id,
                s.subject_code,
                s.subject_name,
                d.title,
                d.file_type,
                d.file_size,
                d.visibility,
                d.status,
                d.review_status,
                d.created_at,
                d.reviewed_at,
                d.rejection_reason
            `;

            let rows;

            if (role === "ADMIN") {
                [rows] = await pool.query(
                    `SELECT ${columns}
                     FROM documents AS d
                     LEFT JOIN subjects AS s
                       ON s.subject_id = d.subject_id
                     WHERE d.subject_id IS NULL
                       AND d.deleted_at IS NULL
                     ORDER BY d.created_at DESC,
                              d.document_id DESC
                     LIMIT 500`
                );
            } else if (
                role === "TEACHER" &&
                Number.isSafeInteger(userId) &&
                userId > 0
            ) {
                [rows] = await pool.query(
                    `SELECT ${columns}
                     FROM documents AS d
                     LEFT JOIN subjects AS s
                       ON s.subject_id = d.subject_id
                     WHERE d.deleted_at IS NULL
                       AND EXISTS (
                           SELECT 1
                           FROM subject_teachers AS st
                           WHERE st.subject_id = d.subject_id
                             AND st.teacher_id = ?
                       )
                     ORDER BY d.created_at DESC,
                              d.document_id DESC
                     LIMIT 500`,
                    [userId]
                );
            } else {
                return res.status(403).json({
                    success: false,
                    message: "Không có quyền xem thư viện"
                });
            }

            return res.status(200).json({
                success: true,
                data: rows
            });
        } catch (error) {
            console.error(
                "[DOCUMENTS MANAGED]",
                error
            );

            return res.status(500).json({
                success: false,
                message: "Không thể tải thư viện tài liệu"
            });
        }
    }
);

// ======================================================
// [05] DAY21 - DANH SÁCH TÀI LIỆU HỎI ĐÁP AI
//
// GET /api/documents/accessible
//
// STUDENT:
// Tất cả tài liệu PUBLIC.
//
// TEACHER:
// Tài liệu PUBLIC trên toàn hệ thống +
// tài liệu thuộc môn mình được phân công.
//
// ADMIN:
// Tài liệu PUBLIC +
// tài liệu dùng chung.
//
// Chỉ trả tài liệu READY + APPROVED.
//
// FIX:
// Đặt trước GET /:id để Express không hiểu
// "accessible" thành document_id.
// ======================================================

router.get(
    "/accessible",
    verifyToken,
    authorizeRoles("STUDENT", "TEACHER", "ADMIN"),
    async (req, res) => {
        try {
            const role = req.user?.role;
            const userId = Number(req.user?.userId);

            if (
                !["STUDENT", "TEACHER", "ADMIN"].includes(role) ||
                !Number.isSafeInteger(userId) ||
                userId <= 0
            ) {
                return res.status(403).json({
                    success: false,
                    message: "Không có quyền xem danh sách tài liệu"
                });
            }

            const params = [];

            let accessCondition =
                "d.visibility = 'PUBLIC'";

            // Giảng viên được hỏi thêm các tài liệu
            // thuộc môn mà mình phụ trách.
            if (role === "TEACHER") {
                accessCondition += `
                    OR EXISTS (
                        SELECT 1
                        FROM subject_teachers AS st
                        WHERE st.subject_id = d.subject_id
                          AND st.teacher_id = ?
                    )
                `;

                params.push(userId);
            }

            // Admin được hỏi thêm tài liệu dùng chung.
            if (role === "ADMIN") {
                accessCondition += `
                    OR d.subject_id IS NULL
                `;
            }

            const [rows] = await pool.query(
                `SELECT
                    d.document_id,
                    d.subject_id,
                    s.subject_code,
                    s.subject_name,
                    d.title,
                    d.visibility,
                    d.file_type,
                    d.file_size,
                    d.created_at
                 FROM documents AS d
                 LEFT JOIN subjects AS s
                    ON s.subject_id = d.subject_id
                 WHERE d.deleted_at IS NULL
                   AND d.status = 'READY'
                   AND d.review_status = 'APPROVED'
                   AND (${accessCondition})
                 ORDER BY
                    s.subject_name ASC,
                    d.title ASC,
                    d.document_id DESC`,
                params
            );

            return res.status(200).json({
                success: true,
                message: "Lấy tài liệu theo quyền thành công",
                data: rows
            });
        } catch (error) {
            console.error(
                "[DOCUMENTS ACCESSIBLE]",
                error
            );

            return res.status(500).json({
                success: false,
                message: "Không thể tải danh sách tài liệu"
            });
        }
    }
);

// ======================================================
// [06] TÌM KIẾM TÀI LIỆU
//
// GET /api/documents/search
// ======================================================

router.get(
    "/search",
    verifyToken,
    authorizeRoles("ADMIN", "TEACHER", "STUDENT"),
    searchDocuments
);

// ======================================================
// [07] CÁC ROUTE CÓ DOCUMENT ID
//
// Các route dạng /:id đặt sau route cố định.
// ======================================================

// Duyệt tài liệu.
router.patch(
    "/:id/approve",
    verifyToken,
    authorizeRoles("ADMIN", "TEACHER"),
    approveDocument
);

// Từ chối tài liệu.
router.patch(
    "/:id/reject",
    verifyToken,
    authorizeRoles("ADMIN", "TEACHER"),
    rejectDocument
);

// Khôi phục tài liệu đã xóa mềm.
router.patch(
    "/:id/restore",
    verifyToken,
    authorizeRoles("ADMIN", "TEACHER"),
    restoreDocument
);

// Xử lý RAG + Docling.
router.post(
    "/:id/process",
    verifyToken,
    authorizeRoles("ADMIN", "TEACHER"),
    processDocumentForRag
);

// Tải file PDF.
router.get(
    "/:id/download",
    verifyToken,
    downloadDocument
);

// Xem chi tiết tài liệu.
router.get(
    "/:id",
    verifyToken,
    getDocumentDetails
);

// Cập nhật metadata tài liệu.
router.patch(
    "/:id",
    verifyToken,
    authorizeRoles("ADMIN", "TEACHER"),
    updateDocument
);

// Xóa mềm tài liệu.
router.delete(
    "/:id",
    verifyToken,
    authorizeRoles("ADMIN", "TEACHER"),
    deleteDocument
);

// ======================================================
// EXPORT ROUTER
// ======================================================

module.exports = router;
