
"use strict";

// ======================================================
// KDOCUMENT | DAY25 - XÁC MINH GIẢNG VIÊN
//
// GET   /api/teacher-verifications/my
// POST  /api/teacher-verifications
// GET   /api/teacher-verifications/admin
// PATCH /api/teacher-verifications/admin/:id
//
// STUDENT gửi hồ sơ.
// ADMIN xét duyệt.
// Phê duyệt -> cấp TEACHER, thu hồi JWT cũ.
// Sau khi lưu MySQL -> gửi email kết quả.
// ======================================================

const { Router } = require("express");
const pool = require("../config/database");
const verifyToken = require("../middleware/auth.middleware");

const {
  sendTeacherReviewMail,
} = require("../services/teacherReviewMail.service");

const router = Router();

router.use(verifyToken);

const VALID_STATUSES = new Set([
  "ALL",
  "PENDING",
  "APPROVED",
  "REJECTED",
]);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ======================================================
// [01] HÀM HỖ TRỢ
// ======================================================

function errorResponse(res, error) {
  if (error?.code === "ER_DUP_ENTRY") {
    return res.status(409).json({
      success: false,
      message: "Bạn đã có hồ sơ đang chờ xét duyệt.",
    });
  }

  console.error("[TEACHER VERIFICATION]", error);

  return res.status(500).json({
    success: false,
    message: "Không thể xử lý yêu cầu xác minh giảng viên.",
  });
}

// Vai trò phải lấy từ JWT đã được xác thực.
function requireRole(role) {
  return (req, res, next) => {
    if (req.user?.role !== role) {
      return res.status(403).json({
        success: false,
        message: "Bạn không có quyền thực hiện thao tác này.",
      });
    }

    next();
  };
}

// ======================================================
// [02] NGƯỜI DÙNG XEM LỊCH SỬ CỦA CHÍNH MÌNH
// ======================================================

router.get("/my", async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT
         request_id,
         lecturer_code,
         department,
         work_email,
         note,
         status,
         review_note,
         created_at,
         reviewed_at
       FROM teacher_verification_requests
       WHERE user_id = ?
       ORDER BY request_id DESC
       LIMIT 20`,
      [req.user.userId]
    );

    return res.json({
      success: true,
      data: rows,
    });
  } catch (error) {
    return errorResponse(res, error);
  }
});

// ======================================================
// [03] STUDENT GỬI YÊU CẦU GIẢNG VIÊN
//
// Không được gửi trùng yêu cầu PENDING.
// Không tự nâng quyền tại đây.
// ======================================================

router.post(
  "/",
  requireRole("STUDENT"),
  async (req, res) => {
    const lecturerCode =
      typeof req.body?.lecturer_code === "string"
        ? req.body.lecturer_code.trim()
        : "";

    const department =
      typeof req.body?.department === "string"
        ? req.body.department.trim()
        : "";

    const workEmail =
      typeof req.body?.work_email === "string"
        ? req.body.work_email.trim().toLowerCase()
        : "";

    const note =
      typeof req.body?.note === "string"
        ? req.body.note.trim()
        : "";

    if (
      lecturerCode.length < 2 ||
      lecturerCode.length > 50 ||
      department.length < 2 ||
      department.length > 150 ||
      (
        workEmail &&
        (
          workEmail.length > 254 ||
          !EMAIL_RE.test(workEmail)
        )
      ) ||
      note.length > 500
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Kiểm tra lại mã giảng viên, khoa/bộ môn, " +
          "email công tác và ghi chú.",
      });
    }

    let conn;

    try {
      conn = await pool.getConnection();
      await conn.beginTransaction();

      // [03.1] Khóa tài khoản, kiểm tra quyền hiện tại.
      const [users] = await conn.query(
        `SELECT role, status, is_active
         FROM users
         WHERE user_id = ?
         FOR UPDATE`,
        [req.user.userId]
      );

      if (
        users.length === 0 ||
        users[0].role !== "STUDENT" ||
        users[0].status !== "ACTIVE" ||
        Number(users[0].is_active) !== 1
      ) {
        await conn.rollback();

        return res.status(403).json({
          success: false,
          message: "Tài khoản không đủ điều kiện gửi hồ sơ.",
        });
      }

      // [03.2] Kiểm tra hồ sơ chờ duyệt.
      const [pending] = await conn.query(
        `SELECT request_id
         FROM teacher_verification_requests
         WHERE user_id = ?
           AND status = 'PENDING'
         LIMIT 1`,
        [req.user.userId]
      );

      if (pending.length > 0) {
        await conn.rollback();

        return res.status(409).json({
          success: false,
          message: "Bạn đã có hồ sơ đang chờ xét duyệt.",
        });
      }

      // [03.3] Lưu yêu cầu mới.
      const [result] = await conn.query(
        `INSERT INTO teacher_verification_requests
         (
           user_id,
           lecturer_code,
           department,
           work_email,
           note
         )
         VALUES (?, ?, ?, ?, ?)`,
        [
          req.user.userId,
          lecturerCode,
          department,
          workEmail || null,
          note || null,
        ]
      );

      await conn.commit();

      return res.status(201).json({
        success: true,
        message: "Đã gửi yêu cầu. Vui lòng theo dõi kết quả.",
        data: {
          request_id: result.insertId,
          status: "PENDING",
        },
      });
    } catch (error) {
      if (conn) {
        await conn.rollback().catch(() => {});
      }

      return errorResponse(res, error);
    } finally {
      if (conn) conn.release();
    }
  }
);

// ======================================================
// [04] ADMIN XEM DANH SÁCH VÀ LỊCH SỬ
//
// Có thể lọc trạng thái:
// ALL / PENDING / APPROVED / REJECTED
// ======================================================

router.get(
  "/admin",
  requireRole("ADMIN"),
  async (req, res) => {
    const status =
      typeof req.query.status === "string"
        ? req.query.status.toUpperCase()
        : "PENDING";

    if (!VALID_STATUSES.has(status)) {
      return res.status(400).json({
        success: false,
        message: "Bộ lọc không hợp lệ.",
      });
    }

    try {
      const filterSql =
        status === "ALL"
          ? ""
          : "WHERE r.status = ?";

      const params =
        status === "ALL" ? [] : [status];

      const [rows] = await pool.query(
        `SELECT
           r.request_id,
           r.user_id,
           r.lecturer_code,
           r.department,
           r.work_email,
           r.note,
           r.status,
           r.review_note,
           r.created_at,
           r.reviewed_at,
           r.reviewer_id,
           u.full_name,
           u.email,
           u.role AS current_role
         FROM teacher_verification_requests r
         JOIN users u
           ON u.user_id = r.user_id
         ${filterSql}
         ORDER BY r.request_id DESC
         LIMIT 100`,
        params
      );

      return res.json({
        success: true,
        data: rows,
      });
    } catch (error) {
      return errorResponse(res, error);
    }
  }
);

// ======================================================
// [05] ADMIN PHÊ DUYỆT / TỪ CHỐI
//
// PATCH /api/teacher-verifications/admin/:id
//
// body:
// {
//   decision: "APPROVED" | "REJECTED",
//   review_note: "Ghi chú"
// }
//
// MySQL commit TRƯỚC khi gửi Gmail.
// SMTP lỗi không rollback kết quả xét duyệt.
// ======================================================

router.patch(
  "/admin/:id",
  requireRole("ADMIN"),
  async (req, res) => {
    const requestId = Number(req.params.id);
    const decision = req.body?.decision;

    const reviewNote =
      typeof req.body?.review_note === "string"
        ? req.body.review_note.trim()
        : "";

    if (
      !Number.isSafeInteger(requestId) ||
      requestId <= 0 ||
      !["APPROVED", "REJECTED"].includes(decision) ||
      reviewNote.length > 500 ||
      (
        decision === "REJECTED" &&
        reviewNote.length < 5
      )
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Quyết định không hợp lệ. " +
          "Từ chối cần ghi lý do ít nhất 5 ký tự.",
      });
    }

    let conn;
    let recipient;

    try {
      conn = await pool.getConnection();
      await conn.beginTransaction();

      // [05.1] Khóa hồ sơ để tránh hai ADMIN xử lý trùng.
      const [requests] = await conn.query(
        `SELECT request_id, user_id, status
         FROM teacher_verification_requests
         WHERE request_id = ?
         FOR UPDATE`,
        [requestId]
      );

      if (requests.length === 0) {
        await conn.rollback();

        return res.status(404).json({
          success: false,
          message: "Không tìm thấy hồ sơ.",
        });
      }

      if (requests[0].status !== "PENDING") {
        await conn.rollback();

        return res.status(409).json({
          success: false,
          message: "Hồ sơ đã được xử lý.",
        });
      }

      // [05.2] Lấy email đăng nhập từ MySQL.
      // Tuyệt đối không lấy địa chỉ nhận mail từ req.body.
      const [owners] = await conn.query(
        `SELECT
           user_id,
           full_name,
           email,
           role,
           status,
           is_active
         FROM users
         WHERE user_id = ?
         FOR UPDATE`,
        [requests[0].user_id]
      );

      if (owners.length === 0) {
        await conn.rollback();

        return res.status(404).json({
          success: false,
          message: "Tài khoản người gửi không tồn tại.",
        });
      }

      const owner = owners[0];

      // [05.3] Phê duyệt thì cấp quyền TEACHER.
      if (decision === "APPROVED") {
        if (
          owner.role !== "STUDENT" ||
          owner.status !== "ACTIVE" ||
          Number(owner.is_active) !== 1
        ) {
          await conn.rollback();

          return res.status(409).json({
            success: false,
            message:
              "Tài khoản đã đổi vai trò " +
              "hoặc không còn hoạt động.",
          });
        }

        await conn.query(
          `UPDATE users
           SET
             role = 'TEACHER',
             auth_version = auth_version + 1
           WHERE user_id = ?`,
          [owner.user_id]
        );
      }

      // [05.4] Lưu quyết định để hiển thị lịch sử ADMIN.
      await conn.query(
        `UPDATE teacher_verification_requests
         SET
           status = ?,
           reviewer_id = ?,
           review_note = ?,
           reviewed_at = NOW()
         WHERE request_id = ?`,
        [
          decision,
          req.user.userId,
          reviewNote || null,
          requestId,
        ]
      );

      // [05.5] Chuẩn bị thông tin gửi Gmail.
      recipient = {
        to: owner.email,
        fullName: owner.full_name,
        requestId,
        decision,
        reviewNote,
      };

      // [05.6] Lưu MySQL trước, sau đó mới gửi mail.
      await conn.commit();
    } catch (error) {
      if (conn) {
        await conn.rollback().catch(() => {});
      }

      return errorResponse(res, error);
    } finally {
      if (conn) conn.release();
    }

    // [05.7] Kết quả đã được lưu.
    // Nếu SMTP lỗi, chỉ đánh dấu email chưa gửi được.
    let notificationSent = false;

    try {
      notificationSent =
        await sendTeacherReviewMail(recipient);
    } catch (mailError) {
      console.error("[TEACHER REVIEW EMAIL]", mailError);
    }

    const mainMessage =
      decision === "APPROVED"
        ? "Đã cấp quyền TEACHER. Người dùng cần đăng nhập lại."
        : "Đã từ chối hồ sơ và lưu lý do.";

    return res.json({
      success: true,
      message:
        mainMessage +
        (
          notificationSent
            ? " Đã gửi Gmail thông báo."
            : " Chưa gửi được Gmail (kiểm tra SMTP)."
        ),
      data: {
        status: decision,
        notification_sent: notificationSent,
      },
    });
  }
);

module.exports = router;
