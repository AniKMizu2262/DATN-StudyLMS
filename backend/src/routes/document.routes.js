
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
  restoreDocument,
} = require("../controllers/document.controller");

const { searchDocuments } = require("../controllers/documentSearch.controller");
const { processDocumentForRag } = require("../controllers/documentProcess.controller");

const router = express.Router();
const managers = authorizeRoles("ADMIN", "TEACHER");
const allRoles = authorizeRoles("ADMIN", "TEACHER", "STUDENT");

// ======================================================
// DAY22 - MIDDLEWARE UPLOAD
// ======================================================

const handleDocumentUpload = (req, res, next) => {
  upload.single("file")(req, res, (error) => {
    if (!error) return next();

    console.error("[DOCUMENT UPLOAD ERROR]", error.message);

    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({
          success: false,
          message: "File PDF vượt quá dung lượng tối đa 200 MB",
        });
      }

      if (error.code === "LIMIT_UNEXPECTED_FILE") {
        return res.status(400).json({
          success: false,
          message: "Chỉ upload một file PDF với trường file",
        });
      }
    }

    return res.status(400).json({
      success: false,
      message: error.message || "Không thể upload file",
    });
  });
};

// ======================================================
// CÁC ROUTE CỐ ĐỊNH - PHẢI NẰM TRƯỚC /:id
// ======================================================

router.post(
  "/upload",
  verifyToken,
  allRoles,
  handleDocumentUpload,
  uploadDocument
);

console.log("[UPLOAD ROUTE CHECK]", {
    verifyToken: typeof verifyToken,
    allRoles: typeof allRoles,
    handleDocumentUpload: typeof handleDocumentUpload,
    uploadDocument: typeof uploadDocument,
});
// Danh sách đóng góp cá nhân, không cho client truyền user_id.
router.get("/my-contributions", verifyToken, authorizeRoles("STUDENT"), async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT d.document_id, d.title, d.subject_id, s.subject_name,
             d.review_status, d.status, d.rejection_reason, d.created_at,
             d.contribution_note, d.visibility
      FROM documents d LEFT JOIN subjects s ON s.subject_id = d.subject_id
      WHERE d.uploaded_by = ? AND d.uploaded_role = 'STUDENT' AND d.deleted_at IS NULL
      ORDER BY d.document_id DESC LIMIT 500`, [req.user.userId]);
    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("[MY CONTRIBUTIONS]", error.message);
    return res.status(500).json({ success: false, message: "Không thể tải đóng góp" });
  }
});

router.get(
  "/public",
  verifyToken,
  allRoles,
  getPublicDocuments
);

router.get(
  "/pending",
  verifyToken,
  managers,
  getPendingDocuments
);

// ======================================================
// [01] TÀI LIỆU CHỜ XỬ LÝ RAG
// ======================================================

router.get("/processable", verifyToken, managers, async (req, res) => {
  try {
    const role = req.user?.role;
    const userId = Number(req.user?.userId);
    let rows;

    if (role === "ADMIN") {
      [rows] = await pool.query(`
        SELECT document_id, title, subject_id, visibility,
               status, review_status, created_at
        FROM documents
        WHERE (subject_id IS NULL OR (uploaded_role = 'ADMIN' AND uploaded_by = ?)) AND review_status = 'APPROVED'
          AND status = 'PENDING' AND deleted_at IS NULL
        ORDER BY created_at DESC, document_id DESC LIMIT 500
      `, [userId]);
    } else if (
      role === "TEACHER" &&
      Number.isSafeInteger(userId) &&
      userId > 0
    ) {
      [rows] = await pool.query(`
        SELECT d.document_id, d.title, d.subject_id,
               d.visibility, d.status, d.review_status, d.created_at
        FROM documents AS d
        WHERE d.review_status = 'APPROVED'
          AND d.status = 'PENDING'
          AND d.deleted_at IS NULL
          AND EXISTS (
            SELECT 1 FROM subject_teachers AS st
            WHERE st.subject_id = d.subject_id
              AND st.teacher_id = ?
          )
        ORDER BY d.created_at DESC, d.document_id DESC LIMIT 500
      `, [userId]);
    } else {
      return res.status(403).json({
        success: false,
        message: "Không có quyền xem danh sách",
      });
    }

    return res.status(200).json({
      success: true,
      data: rows,
    });
  } catch (error) {
    console.error("[DOCUMENTS PROCESSABLE]", error);

    return res.status(500).json({
      success: false,
      message: "Không thể tải tài liệu chờ RAG",
    });
  }
});

// ======================================================
// [02] THƯ VIỆN TÀI LIỆU ĐANG HOẠT ĐỘNG
// ======================================================

router.get("/managed", verifyToken, managers, async (req, res) => {
  try {
    const role = req.user?.role;
    const userId = Number(req.user?.userId);

    const columns = `
      d.document_id, d.subject_id, s.subject_code, s.subject_name,
      d.title, d.file_type, d.file_size, d.visibility,
      d.status, d.review_status, d.created_at, d.reviewed_at,
      d.rejection_reason, d.uploaded_role
    `;

    let rows;

    if (role === "ADMIN") {
      [rows] = await pool.query(`
        SELECT ${columns}
        FROM documents AS d
        LEFT JOIN subjects AS s ON s.subject_id = d.subject_id
        WHERE (d.subject_id IS NULL OR (d.uploaded_role = 'ADMIN' AND d.uploaded_by = ?)) AND d.deleted_at IS NULL
        ORDER BY d.created_at DESC, d.document_id DESC LIMIT 500
      `, [userId]);
    } else if (
      role === "TEACHER" &&
      Number.isSafeInteger(userId) &&
      userId > 0
    ) {
      [rows] = await pool.query(`
        SELECT ${columns}
        FROM documents AS d
        LEFT JOIN subjects AS s ON s.subject_id = d.subject_id
        WHERE d.deleted_at IS NULL
          AND EXISTS (
            SELECT 1 FROM subject_teachers AS st
            WHERE st.subject_id = d.subject_id
              AND st.teacher_id = ?
          )
        ORDER BY d.created_at DESC, d.document_id DESC LIMIT 500
      `, [userId]);
    } else {
      return res.status(403).json({
        success: false,
        message: "Không có quyền xem thư viện",
      });
    }

    return res.status(200).json({
      success: true,
      data: rows,
    });
  } catch (error) {
    console.error("[DOCUMENTS MANAGED]", error);

    return res.status(500).json({
      success: false,
      message: "Không thể tải thư viện tài liệu",
    });
  }
});

// ======================================================
// [03] DAY22 - THÙNG RÁC
// Chỉ trả tài liệu đã xóa thuộc quyền quản lý.
// ======================================================

router.get("/trash", verifyToken, managers, async (req, res) => {
  try {
    const role = req.user?.role;
    const userId = Number(req.user?.userId);

    const columns = `
      d.document_id, d.subject_id, s.subject_code, s.subject_name,
      d.title, d.visibility, d.status, d.review_status,
      d.created_at, d.deleted_at
    `;

    let rows;

    if (role === "ADMIN") {
      [rows] = await pool.query(`
        SELECT ${columns}
        FROM documents AS d
        LEFT JOIN subjects AS s ON s.subject_id = d.subject_id
        WHERE (d.subject_id IS NULL OR (d.uploaded_role = 'ADMIN' AND d.uploaded_by = ?))
          AND d.deleted_at IS NOT NULL
        ORDER BY d.deleted_at DESC, d.document_id DESC LIMIT 500
      `, [userId]);
    } else if (
      role === "TEACHER" &&
      Number.isSafeInteger(userId) &&
      userId > 0
    ) {
      [rows] = await pool.query(`
        SELECT ${columns}
        FROM documents AS d
        LEFT JOIN subjects AS s ON s.subject_id = d.subject_id
        WHERE d.deleted_at IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM subject_teachers AS st
            WHERE st.subject_id = d.subject_id
              AND st.teacher_id = ?
          )
        ORDER BY d.deleted_at DESC, d.document_id DESC LIMIT 500
      `, [userId]);
    } else {
      return res.status(403).json({
        success: false,
        message: "Không có quyền xem thùng rác",
      });
    }

    return res.status(200).json({
      success: true,
      data: rows,
    });
  } catch (error) {
    console.error("[DOCUMENTS TRASH]", error);

    return res.status(500).json({
      success: false,
      message: "Không thể tải tài liệu đã xóa",
    });
  }
});

// ======================================================
// [04] TÌM KIẾM
// ======================================================

router.get("/search", verifyToken, allRoles, searchDocuments);

// ======================================================
// [05] DAY21 - TÀI LIỆU CÓ THỂ HỎI AI
// Phải nằm trước /:id.
// ======================================================

// DAY32 LIBRARY ROUTER: routes phải đứng trước /:id.
router.use("/library", verifyToken, allRoles, require("./library.routes"));

router.get("/accessible", verifyToken, allRoles, async (req, res) => {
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
        message: "Không có quyền xem danh sách tài liệu",
      });
    }

    const params = [];
    let accessCondition = "d.visibility = 'PUBLIC'";

    if (role === "TEACHER") {
      accessCondition += ` OR EXISTS (
        SELECT 1 FROM subject_teachers st
        WHERE st.subject_id = d.subject_id
          AND st.teacher_id = ?
      )`;

      params.push(userId);
    }

    if (role === "ADMIN") {
      accessCondition += " OR d.subject_id IS NULL";
    }

    const [rows] = await pool.query(`
      SELECT d.document_id, d.subject_id, s.subject_code,
             s.subject_name, d.title, d.visibility, d.uploaded_role,
             d.file_type, d.file_size, d.created_at
      FROM documents AS d
      LEFT JOIN subjects AS s ON s.subject_id = d.subject_id
      WHERE d.deleted_at IS NULL
        AND d.status = 'READY'
        AND d.review_status = 'APPROVED'
        AND (${accessCondition})
      ORDER BY s.subject_name ASC, d.title ASC, d.document_id DESC
    `, params);

    return res.status(200).json({
      success: true,
      message: "Lấy tài liệu theo quyền thành công",
      data: rows,
    });
  } catch (error) {
    console.error("[DOCUMENTS ACCESSIBLE]", error);

    return res.status(500).json({
      success: false,
      message: "Không thể tải danh sách tài liệu",
    });
  }
});
// DAY23 - GHI CHÚ PDF CÁ NHÂN
const {
  MAX_ANNOTATIONS_BYTES,
  getMyAnnotations,
  putMyAnnotations,
} = require("../controllers/documentAnnotations.controller");

router.get(
  "/:id/annotations",
  verifyToken,
  authorizeRoles("STUDENT", "TEACHER", "ADMIN"),
  getMyAnnotations
);

// Giới hạn riêng cho bundle ghi chú, không thay đổi giới hạn JSON toàn API.
const annotationBodyParser = express.text({
  type: "text/plain",
  limit: MAX_ANNOTATIONS_BYTES,
});

function parseAnnotationBody(req, res, next) {
  annotationBodyParser(req, res, (error) => {
    if (!error) return next();
    if (error.type === "entity.too.large") {
      return res.status(413).json({
        success: false,
        message: "Dữ liệu ghi chú vượt quá 32 MiB.",
      });
    }
    return next(error);
  });
}

router.put(
  "/:id/annotations",
  verifyToken,
  authorizeRoles("STUDENT", "TEACHER", "ADMIN"),
  parseAnnotationBody,
  putMyAnnotations
);

// ======================================================
// CÁC ROUTE ĐỘNG - GIỮ NGUYÊN CONTROLLERS
// ======================================================

router.patch("/:id/approve", verifyToken, managers, approveDocument);
router.patch("/:id/reject", verifyToken, managers, rejectDocument);
router.patch("/:id/restore", verifyToken, managers, restoreDocument);
router.post("/:id/process", verifyToken, managers, processDocumentForRag);
router.get("/:id/download", verifyToken, downloadDocument);
router.get("/:id", verifyToken, getDocumentDetails);
router.patch("/:id", verifyToken, managers, updateDocument);
router.delete("/:id", verifyToken, managers, deleteDocument);

module.exports = router;
