"use strict";

const express = require("express");
const pool = require("../config/database");
const verifyToken = require("../middleware/auth.middleware");
const authorizeRoles = require("../middleware/role.middleware");
const router = express.Router();

// The database-backed JWT middleware runs before role authorization.
router.use(verifyToken, authorizeRoles("ADMIN"));

// Read-only aggregate queries: never fetch document or submission BLOBs.
async function getOverview(req, res) {
  try {
    const [rows] = await pool.query(`SELECT
      (SELECT COUNT(*) FROM users) AS users_total,
      (SELECT COUNT(*) FROM users WHERE status = 'ACTIVE' AND is_active = 1) AS users_active,
      (SELECT COUNT(*) FROM subjects) AS subjects_total,
      (SELECT COUNT(*) FROM classes) AS classes_total,
      (SELECT COUNT(*) FROM classes WHERE status = 'ACTIVE') AS classes_active,
      (SELECT COUNT(*) FROM documents WHERE deleted_at IS NULL) AS documents_total,
      (SELECT COUNT(*) FROM documents WHERE deleted_at IS NULL AND visibility = 'PUBLIC' AND status = 'READY' AND review_status = 'APPROVED') AS documents_public_ready,
      (SELECT COUNT(*) FROM documents WHERE deleted_at IS NULL AND review_status = 'PENDING') AS documents_pending,
      (SELECT COUNT(*) FROM class_enrollments) AS enrollments_total,
      (SELECT COUNT(*) FROM class_assignments WHERE status <> 'DRAFT') AS assignments_total,
      (SELECT COUNT(*) FROM class_assignment_submissions) AS submissions_total,
      (SELECT COUNT(*) FROM class_assignment_submissions WHERE score IS NOT NULL) AS submissions_graded,
      (SELECT COUNT(*) FROM chat_sessions) AS chat_sessions_total,
      (SELECT COUNT(*) FROM chat_messages WHERE sender_type = 'USER') AS questions_total`);
    const [roles] = await pool.query(`SELECT role, COUNT(*) AS total,
      COUNT(CASE WHEN status = 'ACTIVE' AND is_active = 1 THEN 1 END) AS active
      FROM users GROUP BY role ORDER BY role`);
    const [topDocuments] = await pool.query(`SELECT d.document_id, d.title, COUNT(*) AS questions
      FROM chat_messages m INNER JOIN documents d ON d.document_id = m.document_id
      WHERE m.sender_type = 'USER' AND d.deleted_at IS NULL
      GROUP BY d.document_id, d.title ORDER BY questions DESC, d.document_id ASC LIMIT 5`);
    res.set("Cache-Control", "no-store");
    return res.json({ success: true, data: { totals: rows[0], roles, topDocuments, generatedAt: new Date().toISOString() } });
  } catch (error) {
    console.error("[ADMIN OVERVIEW]", error);
    return res.status(500).json({ success: false, message: "Không thể tải thống kê hệ thống." });
  }
}
router.get("/", getOverview);
module.exports = router;
