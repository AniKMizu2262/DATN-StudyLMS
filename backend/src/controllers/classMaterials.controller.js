
"use strict";

const pool = require("../config/database");
const fs = require("node:fs/promises");
const path = require("node:path");

const UPLOAD_DIR = path.resolve(
  __dirname,
  "../../uploads/documents"
);

const SAFE_FILE_KEY =
  /^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\.pdf$/i;

// ======================================================
// HÀM HỖ TRỢ
// ======================================================

const parseId = (raw) => {
  const value =
    typeof raw === "number" ? String(raw) : raw;

  if (
    typeof value !== "string" ||
    !/^[1-9]\d*$/.test(value)
  ) {
    return null;
  }

  const number = Number(value);

  return Number.isSafeInteger(number)
    ? number
    : null;
};

function fail(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  throw error;
}

function handleError(res, error, action) {
  if (error.code === "ER_DUP_ENTRY") {
    return res.status(409).json({
      success: false,
      message: "Tài liệu đã có trong lớp học",
    });
  }

  if (!error.statusCode) {
    console.error(
      `[CLASS MATERIALS ${action}]`,
      error
    );
  }

  return res.status(
    error.statusCode || 500
  ).json({
    success: false,
    message: error.statusCode
      ? error.message
      : "Không thể xử lý học liệu lớp học",
  });
}

// ======================================================
// KIỂM TRA QUYỀN TRUY CẬP LỚP
//
// ADMIN: Quản trị mọi lớp.
//
// TEACHER:
// - Phải được gán vào class_teachers.
// - Đồng thời còn phụ trách môn tương ứng.
//
// STUDENT:
// - Phải có trong class_enrollments.
// ======================================================

async function getAccess(classId, user) {
  const [rows] = await pool.query(
    `SELECT class_id, subject_id, status
     FROM classes
     WHERE class_id = ?
     LIMIT 1`,
    [classId]
  );

  if (!rows.length) {
    fail(404, "Không tìm thấy lớp học");
  }

  const classroom = rows[0];

  if (user?.role === "ADMIN") {
    return {
      classroom,
      manager: true,
    };
  }

  if (user?.role === "TEACHER") {
    const [assigned] = await pool.query(
      `SELECT 1
       FROM class_teachers ct

       INNER JOIN subject_teachers st
         ON st.teacher_id = ct.teacher_id

       INNER JOIN classes c
         ON c.class_id = ct.class_id
        AND c.subject_id = st.subject_id

       WHERE ct.class_id = ?
         AND ct.teacher_id = ?

       LIMIT 1`,
      [classId, user.userId]
    );

    if (assigned.length) {
      return {
        classroom,
        manager: true,
      };
    }
  }

  if (user?.role === "STUDENT") {
    const [enrolled] = await pool.query(
      `SELECT 1
       FROM class_enrollments
       WHERE class_id = ?
         AND student_id = ?
       LIMIT 1`,
      [classId, user.userId]
    );

    if (enrolled.length) {
      return {
        classroom,
        manager: false,
      };
    }
  }

  fail(
    403,
    "Bạn không có quyền truy cập học liệu của lớp này"
  );
}

// Chỉ sửa học liệu khi có quyền quản lý và lớp ACTIVE.
function checkManager(access) {
  if (!access.manager) {
    fail(
      403,
      "Chỉ giảng viên phụ trách hoặc ADMIN được quản lý học liệu lớp"
    );
  }

  if (access.classroom.status !== "ACTIVE") {
    fail(
      409,
      "Lớp đã lưu trữ, không thể chỉnh sửa học liệu"
    );
  }
}

// Xác minh file PDF gốc thực sự tồn tại.
// Phòng trường hợp bản ghi SQL test có status READY
// nhưng không có file vật lý.
async function checkPhysicalPdf(fileKey) {
  if (
    typeof fileKey !== "string" ||
    !SAFE_FILE_KEY.test(fileKey)
  ) {
    fail(
      409,
      "Đường dẫn PDF gốc không hợp lệ"
    );
  }

  const filePath = path.resolve(
    UPLOAD_DIR,
    ...fileKey.split("/")
  );

  const realRoot = await fs
    .realpath(UPLOAD_DIR)
    .catch(() => null);

  const realFile = await fs
    .realpath(filePath)
    .catch(() => null);

  if (
    !realRoot ||
    !realFile ||
    !realFile.startsWith(
      realRoot + path.sep
    )
  ) {
    fail(
      409,
      "Không tìm thấy PDF gốc hợp lệ trên máy chủ"
    );
  }

  const info = await fs
    .stat(realFile)
    .catch(() => null);

  if (!info?.isFile()) {
    fail(
      409,
      "PDF gốc không tồn tại trên máy chủ"
    );
  }
}

// ======================================================
// GET /api/classes/:id/materials
// DANH SÁCH HỌC LIỆU ĐÃ GẮN VÀO LỚP
// ======================================================

async function listClassMaterials(req, res) {
  try {
    const classId = parseId(req.params.id);

    if (!classId) {
      fail(400, "ID lớp không hợp lệ");
    }

    await getAccess(classId, req.user);

    const [rows] = await pool.query(
      `SELECT
         cm.class_id,
         cm.document_id,
         cm.topic,
         cm.added_at,

         d.title,
         d.document_type,
         d.file_size,
         d.created_at,
         d.visibility,

         u.full_name AS added_by_name

       FROM class_materials cm

       INNER JOIN documents d
         ON d.document_id = cm.document_id

       INNER JOIN users u
         ON u.user_id = cm.added_by

       WHERE cm.class_id = ?
         AND d.deleted_at IS NULL
         AND d.review_status = 'APPROVED'
         AND d.status = 'READY'

       ORDER BY
         cm.topic ASC,
         cm.added_at DESC,
         cm.document_id DESC`,
      [classId]
    );

    return res.status(200).json({
      success: true,
      data: rows,
    });
  } catch (error) {
    return handleError(
      res,
      error,
      "LIST"
    );
  }
}

// ======================================================
// GET /api/classes/:id/materials/available
//
// DANH SÁCH PDF CÓ THỂ THÊM VÀO LỚP
// CHỈ NGƯỜI QUẢN LÝ ĐƯỢC XEM.
// ======================================================

async function listAvailableMaterials(req, res) {
  try {
    const classId = parseId(req.params.id);

    if (!classId) {
      fail(400, "ID lớp không hợp lệ");
    }

    const access = await getAccess(
      classId,
      req.user
    );

    if (!access.manager) {
      fail(
        403,
        "Bạn không có quyền thêm học liệu"
      );
    }

    const [rows] = await pool.query(
      `SELECT
         d.document_id,
         d.title,
         d.document_type,
         d.file_size,
         d.created_at,
         d.visibility

       FROM documents d

       WHERE d.subject_id = ?
         AND d.deleted_at IS NULL
         AND d.review_status = 'APPROVED'
         AND d.status = 'READY'
         AND (
           d.visibility = 'PUBLIC'
           OR (? = 'TEACHER' AND d.visibility = 'PRIVATE')
           OR (? = 'ADMIN' AND d.visibility = 'PRIVATE'
               AND d.uploaded_role = 'ADMIN'
               AND d.uploaded_by = ?)
         )

         AND NOT EXISTS (
           SELECT 1
           FROM class_materials cm
           WHERE cm.class_id = ?
             AND cm.document_id = d.document_id
         )

       ORDER BY
         d.created_at DESC,
         d.document_id DESC

       LIMIT 500`,
      [
        access.classroom.subject_id,
        req.user.role,
        req.user.role,
        req.user.userId,
        classId,
      ]
    );

    return res.status(200).json({
      success: true,
      data: rows,
    });
  } catch (error) {
    return handleError(
      res,
      error,
      "AVAILABLE"
    );
  }
}

// ======================================================
// POST /api/classes/:id/materials
//
// THÊM PDF CÓ SẴN VÀO LỚP
// KHÔNG UPLOAD LẠI, KHÔNG XỬ LÝ RAG LẠI.
// ======================================================

async function addClassMaterial(req, res) {
  try {
    const classId = parseId(req.params.id);
    const documentId = parseId(
      req.body?.document_id
    );

    const rawTopic =
      req.body?.topic === undefined
        ? "Tài liệu học tập"
        : req.body.topic;

    const topic =
      typeof rawTopic === "string"
        ? rawTopic.trim()
        : "";

    if (
      !classId ||
      !documentId ||
      !topic ||
      topic.length > 120
    ) {
      fail(
        400,
        "ID lớp, tài liệu hoặc chủ đề không hợp lệ"
      );
    }

    const access = await getAccess(
      classId,
      req.user
    );

    checkManager(access);

    // PDF phải thuộc môn học của lớp, đã duyệt và READY.
    // PRIVATE được phép vì chính thao tác thêm vào lớp là cấp quyền.
    const [docs] = await pool.query(
      `SELECT
         document_id,
         file_key

       FROM documents

       WHERE document_id = ?
         AND subject_id = ?
         AND deleted_at IS NULL
         AND review_status = 'APPROVED'
         AND status = 'READY'
         AND (
           visibility = 'PUBLIC'
           OR (? = 'TEACHER' AND visibility = 'PRIVATE')
           OR (? = 'ADMIN' AND visibility = 'PRIVATE'
               AND uploaded_role = 'ADMIN'
               AND uploaded_by = ?)
         )

       LIMIT 1`,
      [
        documentId,
        access.classroom.subject_id,
        req.user.role,
        req.user.role,
        req.user.userId,
      ]
    );

    if (!docs.length) {
      fail(
        409,
        "Tài liệu không thuộc môn này hoặc chưa được duyệt và xử lý xong"
      );
    }

    // Không đưa PDF giả hoặc bị mất file vào lớp.
    await checkPhysicalPdf(
      docs[0].file_key
    );

    await pool.query(
      `INSERT INTO class_materials (
         class_id,
         document_id,
         topic,
         added_by
       )
       VALUES (?, ?, ?, ?)`,
      [
        classId,
        documentId,
        topic,
        req.user.userId,
      ]
    );

    return res.status(201).json({
      success: true,
      message:
        "Đã thêm tài liệu vào lớp",
      data: {
        class_id: classId,
        document_id: documentId,
        topic,
      },
    });
  } catch (error) {
    return handleError(
      res,
      error,
      "ADD"
    );
  }
}

// ======================================================
// DELETE /api/classes/:id/materials/:documentId
//
// GỠ LIÊN KẾT TÀI LIỆU KHỎI LỚP.
// KHÔNG XÓA PDF GỐC HOẶC RAG.
// ======================================================

async function removeClassMaterial(req, res) {
  try {
    const classId = parseId(req.params.id);
    const documentId = parseId(
      req.params.documentId
    );

    if (!classId || !documentId) {
      fail(
        400,
        "ID lớp hoặc tài liệu không hợp lệ"
      );
    }

    const access = await getAccess(
      classId,
      req.user
    );

    checkManager(access);

    const [result] = await pool.query(
      `DELETE FROM class_materials
       WHERE class_id = ?
         AND document_id = ?`,
      [classId, documentId]
    );

    if (!result.affectedRows) {
      fail(
        404,
        "Tài liệu không có trong lớp này"
      );
    }

    return res.status(200).json({
      success: true,
      message:
        "Đã gỡ tài liệu khỏi lớp, PDF và dữ liệu RAG vẫn được giữ nguyên",
      data: {
        class_id: classId,
        document_id: documentId,
      },
    });
  } catch (error) {
    return handleError(
      res,
      error,
      "REMOVE"
    );
  }
}

// ======================================================
// EXPORT CONTROLLER
// ======================================================

module.exports = {
  listClassMaterials,
  listAvailableMaterials,
  addClassMaterial,
  removeClassMaterial,
};
