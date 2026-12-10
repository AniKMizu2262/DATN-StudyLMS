"use strict";

const pool = require("../config/database");

const parseId = (value) => {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (!/^[1-9]\d*$/.test(String(value))) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed <= 4294967295 ? parsed : null;
};

/**
 * Danh sách học liệu cho AI của STUDENT/TEACHER.
 * - Không chọn lớp: chỉ học liệu PUBLIC toàn hệ thống.
 * - Chọn lớp: học liệu PUBLIC cùng môn/tài liệu dùng chung,
 *   cộng tài liệu PRIVATE được chia sẻ trực tiếp vào lớp.
 * Việc kiểm tra membership được thực hiện ở backend.
 */
const listRagDocuments = async (req, res) => {
  const role = String(req.user?.role || "").toUpperCase();
  const userId = parseId(req.user?.userId);

  if (!userId || !["STUDENT", "TEACHER"].includes(role)) {
    return res.status(403).json({ success: false, message: "Không có quyền xem danh sách học liệu AI" });
  }

  const rawClassId = req.query?.class_id;
  const classId = rawClassId === undefined || rawClassId === "" ? null : parseId(rawClassId);
  if (rawClassId !== undefined && rawClassId !== "" && classId === null) {
    return res.status(400).json({ success: false, message: "Mã lớp không hợp lệ" });
  }

  try {
    if (classId === null) {
      const [rows] = await pool.query(
        `SELECT d.document_id, d.subject_id, s.subject_code, s.subject_name,
                d.title, d.visibility, d.document_type, d.file_type,
                d.file_size, d.created_at
         FROM documents d
         LEFT JOIN subjects s ON s.subject_id = d.subject_id
         WHERE d.visibility = 'PUBLIC'
           AND d.deleted_at IS NULL
           AND d.status = 'READY'
           AND d.review_status = 'APPROVED'
         ORDER BY s.subject_name ASC, d.title ASC, d.document_id DESC
         LIMIT 1000`
      );
      return res.status(200).json({ success: true, data: rows, context: { type: "PUBLIC", class_id: null } });
    }

    const membershipSql = role === "STUDENT"
      ? `EXISTS (SELECT 1 FROM class_enrollments ce
                WHERE ce.class_id = c.class_id AND ce.student_id = ?)`
      : `EXISTS (
           SELECT 1 FROM class_teachers ct
           INNER JOIN subject_teachers st
             ON st.teacher_id = ct.teacher_id AND st.subject_id = c.subject_id
           WHERE ct.class_id = c.class_id AND ct.teacher_id = ?
         )`;

    const [classes] = await pool.query(
      `SELECT c.class_id, c.subject_id, c.class_name, c.status,
              s.subject_code, s.subject_name
       FROM classes c
       INNER JOIN subjects s ON s.subject_id = c.subject_id
       WHERE c.class_id = ? AND ${membershipSql}
       LIMIT 1`,
      [classId, userId]
    );

    if (!classes.length) {
      return res.status(403).json({ success: false, message: "Bạn không phải thành viên hoặc giảng viên phụ trách lớp này" });
    }

    const classroom = classes[0];
    const [rows] = await pool.query(
      `SELECT DISTINCT
          d.document_id, d.subject_id, s.subject_code, s.subject_name,
          d.title, d.visibility, d.document_type, d.file_type,
          d.file_size, d.created_at
       FROM documents d
       LEFT JOIN subjects s ON s.subject_id = d.subject_id
       WHERE d.deleted_at IS NULL
         AND d.status = 'READY'
         AND d.review_status = 'APPROVED'
         AND (
           (d.visibility = 'PUBLIC'
             AND (d.subject_id = ? OR d.subject_id IS NULL))
           OR
           (d.visibility = 'PRIVATE'
             AND d.subject_id = ?
             AND (
               EXISTS (
                 SELECT 1 FROM class_materials cm
                 WHERE cm.class_id = ? AND cm.document_id = d.document_id
               )
               OR EXISTS (
                 SELECT 1
                 FROM class_posts p
                 INNER JOIN class_post_documents pd ON pd.post_id = p.post_id
                 WHERE p.class_id = ? AND pd.document_id = d.document_id
               )
             )
           )
         )
       ORDER BY d.visibility ASC, s.subject_name ASC, d.title ASC, d.document_id DESC
       LIMIT 1000`,
      [classroom.subject_id, classroom.subject_id, classId, classId]
    );

    return res.status(200).json({
      success: true,
      data: rows,
      context: {
        type: "CLASS",
        class_id: Number(classroom.class_id),
        class_name: classroom.class_name,
        subject_id: Number(classroom.subject_id),
        subject_code: classroom.subject_code,
        subject_name: classroom.subject_name,
        status: classroom.status,
      },
    });
  } catch (error) {
    console.error("[RAG DOCUMENTS]", error);
    return res.status(500).json({ success: false, message: "Không thể tải học liệu cho trợ lý AI" });
  }
};

module.exports = { listRagDocuments };
