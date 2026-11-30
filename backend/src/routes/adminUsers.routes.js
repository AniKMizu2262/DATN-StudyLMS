
"use strict";

const express = require("express");
const bcrypt = require("bcryptjs");
const pool = require("../config/database");
const verifyToken = require("../middleware/auth.middleware");
const authorizeRoles = require("../middleware/role.middleware");

const router = express.Router();
const VALID_ROLES = new Set(["STUDENT", "TEACHER"]);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function validateUser(body, creating = false) {
  const fullName =
    typeof body?.full_name === "string"
      ? body.full_name.trim()
      : "";

  const email =
    typeof body?.email === "string"
      ? body.email.trim().toLowerCase()
      : "";

  const role = body?.role;
  const password = body?.password;

  if (!fullName || fullName.length > 100) {
    return {
      error: "Họ tên phải dài từ 1 đến 100 ký tự.",
    };
  }

  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    return {
      error: "Email không hợp lệ.",
    };
  }

  if (!VALID_ROLES.has(role)) {
    return {
      error: "Chỉ được chọn STUDENT hoặc TEACHER.",
    };
  }

  if (creating) {
    if (
      typeof password !== "string" ||
      password.length < 8 ||
      Buffer.byteLength(password, "utf8") > 72
    ) {
      return {
        error:
          "Mật khẩu cần ít nhất 8 ký tự, tối đa 72 byte.",
      };
    }
  }

  return {
    value: { fullName, email, role, password },
  };
}

function respondError(res, error) {
  if (error?.code === "ER_DUP_ENTRY") {
    return res.status(409).json({
      success: false,
      message: "Email đã được sử dụng.",
    });
  }

  console.error("[DAY24 ADMIN USERS]", error);

  return res.status(500).json({
    success: false,
    message: "Lỗi xử lý tài khoản.",
  });
}

// ======================================================
// [01] CHẶN TRUY CẬP NẾU KHÔNG PHẢI ADMIN
// ======================================================

router.use(
  verifyToken,
  authorizeRoles("ADMIN"),
  async (req, res, next) => {
    try {
      const adminId = parseId(req.user?.userId);

      if (!adminId) {
        return res.status(401).json({
          success: false,
          message: "JWT không hợp lệ.",
        });
      }

      const [admins] = await pool.query(
        `SELECT user_id
         FROM users
         WHERE user_id = ?
           AND role = 'ADMIN'
           AND is_active = 1
         LIMIT 1`,
        [adminId]
      );

      if (admins.length === 0) {
        return res.status(403).json({
          success: false,
          message: "Tài khoản không còn quyền ADMIN.",
        });
      }

      next();
    } catch (error) {
      respondError(res, error);
    }
  }
);

// ======================================================
// [02] READ - DANH SÁCH TÀI KHOẢN
// GET /api/admin/users
// ======================================================

router.get("/", async (_req, res) => {
  try {
    const [users] = await pool.query(
      `SELECT
         user_id,
         full_name,
         email,
         role,
         is_active
       FROM users
       ORDER BY user_id DESC
       LIMIT 500`
    );

    return res.json({
      success: true,
      data: users,
    });
  } catch (error) {
    return respondError(res, error);
  }
});

// ======================================================
// [03] CREATE - TẠO TÀI KHOẢN
// POST /api/admin/users
// ======================================================

router.post("/", async (req, res) => {
  const check = validateUser(req.body, true);

  if (check.error) {
    return res.status(400).json({
      success: false,
      message: check.error,
    });
  }

  const { fullName, email, role, password } =
    check.value;

  try {
    const passwordHash = await bcrypt.hash(
      password,
      12
    );

    const [result] = await pool.query(
      `INSERT INTO users
         (full_name, email, password_hash, role, is_active)
       VALUES (?, ?, ?, ?, 1)`,
      [fullName, email, passwordHash, role]
    );

    return res.status(201).json({
      success: true,
      message: "Đã tạo tài khoản.",
      data: {
        user_id: result.insertId,
        full_name: fullName,
        email,
        role,
        is_active: 1,
      },
    });
  } catch (error) {
    return respondError(res, error);
  }
});

// ======================================================
// [04] UPDATE - SỬA THÔNG TIN / VAI TRÒ
// PATCH /api/admin/users/:id
// ======================================================

router.patch("/:id", async (req, res) => {
  const id = parseId(req.params.id);

  if (!id) {
    return res.status(400).json({
      success: false,
      message: "ID không hợp lệ.",
    });
  }

  const check = validateUser(req.body);

  if (check.error) {
    return res.status(400).json({
      success: false,
      message: check.error,
    });
  }

  const { fullName, email, role } = check.value;

  const conn = await pool
    .getConnection()
    .catch((error) => {
      console.error("[DAY24 CONNECTION]", error);
      return null;
    });

  if (!conn) {
    return res.status(500).json({
      success: false,
      message: "Không kết nối được MySQL.",
    });
  }

  try {
    await conn.beginTransaction();

    const [rows] = await conn.query(
      `SELECT user_id, role
       FROM users
       WHERE user_id = ?
       FOR UPDATE`,
      [id]
    );

    if (rows.length === 0) {
      await conn.rollback();

      return res.status(404).json({
        success: false,
        message: "Không tìm thấy tài khoản.",
      });
    }

    if (rows[0].role === "ADMIN") {
      await conn.rollback();

      return res.status(403).json({
        success: false,
        message:
          "Không sửa tài khoản ADMIN tại màn hình này.",
      });
    }

    await conn.query(
      `UPDATE users
       SET full_name = ?,
           email = ?,
           role = ?
       WHERE user_id = ?`,
      [fullName, email, role, id]
    );

    // Gỡ phân công môn khi hạ TEACHER xuống STUDENT.
    if (
      rows[0].role === "TEACHER" &&
      role === "STUDENT"
    ) {
      await conn.query(
        `DELETE FROM subject_teachers
         WHERE teacher_id = ?`,
        [id]
      );
    }

    await conn.commit();

    return res.json({
      success: true,
      message:
        "Đã cập nhật tài khoản. Nếu đổi vai trò, người dùng phải đăng nhập lại.",
    });
  } catch (error) {
    await conn.rollback();
    return respondError(res, error);
  } finally {
    conn.release();
  }
});

// ======================================================
// [05] DELETE - VÔ HIỆU HÓA TÀI KHOẢN
// DELETE /api/admin/users/:id
// ======================================================

router.delete("/:id", async (req, res) => {
  const id = parseId(req.params.id);

  if (!id) {
    return res.status(400).json({
      success: false,
      message: "ID không hợp lệ.",
    });
  }

  try {
    const [result] = await pool.query(
      `UPDATE users
       SET is_active = 0
       WHERE user_id = ?
         AND role <> 'ADMIN'`,
      [id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Không có tài khoản phù hợp để khóa.",
      });
    }

    return res.json({
      success: true,
      message:
        "Đã vô hiệu hóa tài khoản; lịch sử được giữ nguyên.",
    });
  } catch (error) {
    return respondError(res, error);
  }
});

// ======================================================
// [06] RESTORE - KÍCH HOẠT LẠI TÀI KHOẢN
// PATCH /api/admin/users/:id/restore
// ======================================================

router.patch("/:id/restore", async (req, res) => {
  const id = parseId(req.params.id);

  if (!id) {
    return res.status(400).json({
      success: false,
      message: "ID không hợp lệ.",
    });
  }

  try {
    const [result] = await pool.query(
      `UPDATE users
       SET is_active = 1
       WHERE user_id = ?
         AND role <> 'ADMIN'`,
      [id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message:
          "Không có tài khoản phù hợp để kích hoạt.",
      });
    }

    return res.json({
      success: true,
      message: "Đã kích hoạt lại tài khoản.",
    });
  } catch (error) {
    return respondError(res, error);
  }
});

module.exports = router;
