
"use strict";

const pool = require("../config/database");
const { canReadDocument } = require("./document.controller");

const MAX_ANNOTATIONS_BYTES = 32 * 1024 * 1024;

function idsFromRequest(req) {
  const documentId = Number(req.params.id);
  const userId = Number(req.user?.userId);

  if (
    !Number.isSafeInteger(documentId) ||
    documentId <= 0 ||
    !Number.isSafeInteger(userId) ||
    userId <= 0
  ) {
    return null;
  }

  return { documentId, userId };
}

// Ghi chú cá nhân chỉ được đọc/lưu nếu người dùng có quyền đọc PDF.
// Giữ nguyên phân quyền theo môn, tài liệu dùng chung và tài liệu công khai.
async function canAnnotate(documentId, user) {
  const [rows] = await pool.query(
    `SELECT document_id, subject_id, uploaded_by, uploaded_role,
            visibility, review_status, status, deleted_at
     FROM documents
     WHERE document_id = ? AND deleted_at IS NULL
     LIMIT 1`,
    [documentId]
  );

  return rows.length > 0 && await canReadDocument(rows[0], user);
}

// GET /api/documents/:id/annotations
async function getMyAnnotations(req, res) {
  try {
    if (!["STUDENT", "TEACHER", "ADMIN"].includes(req.user?.role)) {
      return res.status(403).json({
        success: false,
        message: "Bạn không có quyền dùng ghi chú cá nhân.",
      });
    }

    const ids = idsFromRequest(req);

    if (!ids) {
      return res.status(400).json({
        success: false,
        message: "Mã tài liệu không hợp lệ.",
      });
    }

    if (!(await canAnnotate(ids.documentId, req.user))) {
      return res.status(403).json({
        success: false,
        message: "Tài liệu không còn quyền truy cập.",
      });
    }

    const [rows] = await pool.query(
      `SELECT annotations_json, updated_at
       FROM document_annotation_drafts
       WHERE user_id = ?
         AND document_id = ?
       LIMIT 1`,
      [ids.userId, ids.documentId]
    );

    return res.json({
      success: true,
      data: {
        bundle: rows[0]?.annotations_json ?? null,
        updated_at: rows[0]?.updated_at ?? null,
      },
    });
  } catch (error) {
    console.error("[ANNOTATIONS GET]", error);

    return res.status(500).json({
      success: false,
      message: "Không đọc được ghi chú cá nhân.",
    });
  }
}

// PUT /api/documents/:id/annotations
async function putMyAnnotations(req, res) {
  try {
    if (!["STUDENT", "TEACHER", "ADMIN"].includes(req.user?.role)) {
      return res.status(403).json({
        success: false,
        message: "Bạn không có quyền lưu ghi chú cá nhân.",
      });
    }

    const ids = idsFromRequest(req);

    if (!ids) {
      return res.status(400).json({
        success: false,
        message: "Mã tài liệu không hợp lệ.",
      });
    }

    const bundle = req.body;

    if (typeof bundle !== "string" || !bundle.length) {
      return res.status(400).json({
        success: false,
        message: "Dữ liệu ghi chú không hợp lệ.",
      });
    }

    if (Buffer.byteLength(bundle, "utf8") > MAX_ANNOTATIONS_BYTES) {
      return res.status(413).json({
        success: false,
        message: "Dữ liệu ghi chú vượt quá 32 MiB.",
      });
    }

    let parsed;

    try {
      parsed = JSON.parse(bundle);
    } catch {
      return res.status(400).json({
        success: false,
        message: "Ghi chú phải là JSON hợp lệ.",
      });
    }

    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed)
    ) {
      return res.status(400).json({
        success: false,
        message: "Định dạng ghi chú không hợp lệ.",
      });
    }

    if (!(await canAnnotate(ids.documentId, req.user))) {
      return res.status(403).json({
        success: false,
        message: "Tài liệu không còn quyền truy cập.",
      });
    }

    await pool.query(
      `INSERT INTO document_annotation_drafts
         (user_id, document_id, annotations_json)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE
         annotations_json = VALUES(annotations_json),
         updated_at = CURRENT_TIMESTAMP`,
      [ids.userId, ids.documentId, bundle]
    );

    return res.json({
      success: true,
      message: "Đã lưu ghi chú cá nhân.",
    });
  } catch (error) {
    console.error("[ANNOTATIONS PUT]", error);

    return res.status(500).json({
      success: false,
      message: "Không lưu được ghi chú cá nhân.",
    });
  }
}

module.exports = {
  MAX_ANNOTATIONS_BYTES,
  getMyAnnotations,
  putMyAnnotations,
};
