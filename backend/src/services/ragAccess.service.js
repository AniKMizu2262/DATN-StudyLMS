"use strict";

const pool = require("../config/database");

const parseUserId = (value) => {
  if (typeof value === "number") return Number.isSafeInteger(value) && value > 0 ? value : null;
  if (typeof value === "string" && /^[1-9]\d*$/.test(value)) {
    const id = Number(value);
    return Number.isSafeInteger(id) ? id : null;
  }
  return null;
};

const parseClassId = (value) => {
  if (typeof value === "number") return Number.isSafeInteger(value) && value > 0 && value <= 4294967295 ? value : null;
  if (typeof value === "string" && /^[1-9]\d*$/.test(value)) {
    const id = Number(value);
    return Number.isSafeInteger(id) && id <= 4294967295 ? id : null;
  }
  return null;
};

/**
 * classId === undefined: legacy access check (used only for old citations).
 * classId === null: public-library scope; STUDENT/TEACHER can only use PUBLIC.
 * classId > 0: class scope; user must belong to/manage that class and the
 * document must be public for that subject/common library or shared privately
 * into that exact class.
 */
const checkDocumentRagAccess = async (documentId, user, classId) => {
  if (!Number.isSafeInteger(documentId) || documentId <= 0) {
    throw new Error("Mã tài liệu không hợp lệ");
  }
  if (!user || typeof user !== "object") return null;

  const userId = parseUserId(user.userId);
  const role = String(user.role || "").toUpperCase();
  if (userId === null || !["STUDENT", "TEACHER", "ADMIN"].includes(role)) return null;

  // ADMIN giữ nguyên quyền AI hiện tại, không tham gia context Classroom.
  if (role === "ADMIN") classId = undefined;

  if (classId !== undefined && classId !== null) {
    const validClassId = parseClassId(classId);
    if (validClassId === null || !["STUDENT", "TEACHER"].includes(role)) return null;

    const membership = role === "STUDENT"
      ? `EXISTS (
           SELECT 1 FROM class_enrollments ce
           WHERE ce.class_id = c.class_id AND ce.student_id = ?
         )`
      : `EXISTS (
           SELECT 1 FROM class_teachers ct
           INNER JOIN subject_teachers st
             ON st.teacher_id = ct.teacher_id AND st.subject_id = c.subject_id
           WHERE ct.class_id = c.class_id AND ct.teacher_id = ?
         )`;

    const [rows] = await pool.query(
      `SELECT d.document_id, d.title, d.subject_id, d.visibility,
              d.status, d.review_status
       FROM documents d
       WHERE d.document_id = ?
         AND d.deleted_at IS NULL
         AND d.status = 'READY'
         AND d.review_status = 'APPROVED'
         AND EXISTS (
           SELECT 1
           FROM classes c
           WHERE c.class_id = ?
             AND ${membership}
             AND (
               (d.visibility = 'PUBLIC'
                 AND (d.subject_id = c.subject_id OR d.subject_id IS NULL))
               OR
               (d.visibility = 'PRIVATE'
                 AND d.subject_id = c.subject_id
                 AND (
                   EXISTS (
                     SELECT 1 FROM class_materials cm
                     WHERE cm.class_id = c.class_id AND cm.document_id = d.document_id
                   )
                   OR EXISTS (
                     SELECT 1
                     FROM class_posts p
                     INNER JOIN class_post_documents pd ON pd.post_id = p.post_id
                     WHERE p.class_id = c.class_id AND pd.document_id = d.document_id
                   )
                 )
               )
             )
         )
       LIMIT 1`,
      [documentId, validClassId, userId]
    );
    return rows[0] || null;
  }

  // Explicit null is the new public-library scope for STUDENT/TEACHER.
  // It deliberately does not inherit private access from another class.
  if (classId === null && role !== "ADMIN") {
    const [rows] = await pool.query(
      `SELECT d.document_id, d.title, d.subject_id, d.visibility,
              d.status, d.review_status
       FROM documents d
       WHERE d.document_id = ?
         AND d.deleted_at IS NULL
         AND d.status = 'READY'
         AND d.review_status = 'APPROVED'
         AND d.visibility = 'PUBLIC'
       LIMIT 1`,
      [documentId]
    );
    return rows[0] || null;
  }

  // Legacy path retained for old citation links that do not carry a scope.
  const [rows] = await pool.query(
    `SELECT d.document_id, d.title, d.subject_id, d.visibility,
            d.status, d.review_status
     FROM documents d
     WHERE d.document_id = ?
       AND d.deleted_at IS NULL
       AND d.status = 'READY'
       AND d.review_status = 'APPROVED'
       AND (
         d.visibility = 'PUBLIC'
         OR (
           ? = 'STUDENT'
           AND d.visibility = 'PRIVATE'
           AND EXISTS (
             SELECT 1
             FROM class_enrollments ce
             INNER JOIN classes c ON c.class_id = ce.class_id AND c.subject_id = d.subject_id
             WHERE ce.student_id = ?
               AND (
                 EXISTS (SELECT 1 FROM class_materials cm WHERE cm.class_id = c.class_id AND cm.document_id = d.document_id)
                 OR EXISTS (
                   SELECT 1 FROM class_posts p
                   INNER JOIN class_post_documents pd ON pd.post_id = p.post_id
                   WHERE p.class_id = c.class_id AND pd.document_id = d.document_id
                 )
               )
           )
         )
         OR (
           ? = 'TEACHER'
           AND EXISTS (SELECT 1 FROM subject_teachers st WHERE st.subject_id = d.subject_id AND st.teacher_id = ?)
         )
         OR (
           ? = 'ADMIN'
           AND (d.subject_id IS NULL OR (d.visibility = 'PRIVATE' AND d.uploaded_role = 'ADMIN' AND d.uploaded_by = ?))
         )
       )
     LIMIT 1`,
    [documentId, role, userId, role, userId, role, userId]
  );

  return rows[0] || null;
};

module.exports = { checkDocumentRagAccess };
