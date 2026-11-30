
"use strict";

// ======================================================
// KDOCUMENT - DAY24 | JWT MIDDLEWARE
//
// 1. Xác minh chữ ký và thời hạn JWT.
// 2. Kiểm tra tài khoản còn tồn tại.
// 3. Kiểm tra status và is_active.
// 4. So sánh authVersion với MySQL.
// 5. Kiểm tra vai trò thực tế.
// 6. Gắn req.user cho các controller.
//
// Không tin trạng thái/role chỉ từ JWT cũ.
// ======================================================

const jwt = require("jsonwebtoken");
const pool = require("../config/database");

const verifyToken = async (req, res, next) => {
  try {
    // [01] Lấy JWT trong Authorization header.
    const authHeader = req.headers.authorization;

    if (
      !authHeader ||
      !/^Bearer\s+\S+$/i.test(authHeader)
    ) {
      return res.status(401).json({
        success: false,
        message: "Vui lòng đăng nhập để tiếp tục",
      });
    }

    const token = authHeader.replace(
      /^Bearer\s+/i,
      ""
    );

    // [02] Xác minh JWT.
    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET
    );

    if (
      !decoded ||
      typeof decoded !== "object" ||
      !Number.isSafeInteger(decoded.userId) ||
      decoded.userId <= 0 ||
      !Number.isSafeInteger(decoded.authVersion)
    ) {
      return res.status(401).json({
        success: false,
        message:
          "Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.",
      });
    }

    // [03] Lấy dữ liệu tài khoản hiện tại.
    const [rows] = await pool.query(
      `SELECT
         user_id,
         full_name,
         email,
         role,
         status,
         is_active,
         auth_version
       FROM users
       WHERE user_id = ?
       LIMIT 1`,
      [decoded.userId]
    );

    if (rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: "Tài khoản không tồn tại",
      });
    }

    const user = rows[0];

    // [04] Kiểm tra tài khoản còn hoạt động.
    if (
      user.status !== "ACTIVE" ||
      Number(user.is_active) !== 1
    ) {
      return res.status(403).json({
        success: false,
        message: "Tài khoản hiện không hoạt động",
      });
    }

    // [05] Thu hồi toàn bộ JWT phiên bản cũ.
    //
    // Khi reset mật khẩu:
    // UPDATE users
    // SET auth_version = auth_version + 1
    //
    // JWT cũ không còn khớp với MySQL.
    if (
      decoded.authVersion !==
      Number(user.auth_version)
    ) {
      return res.status(401).json({
        success: false,
        message:
          "Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại.",
      });
    }

    // [06] Vai trò JWT phải khớp database.
    if (decoded.role !== user.role) {
      return res.status(401).json({
        success: false,
        message:
          "Quyền tài khoản đã thay đổi. Vui lòng đăng nhập lại.",
      });
    }

    // [07] Chuyển dữ liệu thực tế cho controller.
    req.user = {
      userId: user.user_id,
      fullName: user.full_name,
      email: user.email,
      role: user.role,
      authVersion: Number(user.auth_version),
    };

    return next();
  } catch (error) {
    if (
      error.name === "JsonWebTokenError" ||
      error.name === "TokenExpiredError" ||
      error.name === "NotBeforeError"
    ) {
      return res.status(401).json({
        success: false,
        message: "Token không hợp lệ hoặc đã hết hạn",
      });
    }

    console.error(
      "[AUTH MIDDLEWARE]",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Lỗi xác thực người dùng",
    });
  }
};

module.exports = verifyToken;
