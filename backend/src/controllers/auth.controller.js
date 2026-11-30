
"use strict";

// ======================================================
// KDOCUMENT - DAY24 | AUTH CONTROLLER
//
// POST /api/auth/login
// Đăng nhập bằng email và mật khẩu.
//
// JWT chứa authVersion để kiểm soát phiên.
// Mỗi lần reset mật khẩu, auth_version trong MySQL tăng.
// Token cũ không còn được chấp nhận.
// ======================================================

const pool = require("../config/database");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const login = async (req, res) => {
  try {
    // [01] Chuẩn hóa và kiểm tra dữ liệu đăng nhập.
    const email =
      typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "";

    const password = req.body?.password;

    if (
      !email ||
      typeof password !== "string" ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Vui lòng nhập email và mật khẩu",
      });
    }

    // [02] Lấy tài khoản cùng trạng thái hiện tại.
    const [rows] = await pool.query(
      `SELECT
         user_id,
         full_name,
         email,
         password_hash,
         role,
         status,
         is_active,
         auth_version
       FROM users
       WHERE email = ?
       LIMIT 1`,
      [email]
    );

    const invalidCredentials = {
      success: false,
      message: "Email hoặc mật khẩu không chính xác",
    };

    // [03] Không tiết lộ email có tồn tại hay không.
    if (rows.length === 0) {
      return res.status(401).json(invalidCredentials);
    }

    const user = rows[0];

    // [04] Đối chiếu mật khẩu bcrypt.
    const passwordCorrect = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!passwordCorrect) {
      return res.status(401).json(invalidCredentials);
    }

    // [05] Kiểm tra trạng thái tài khoản.
    //
    // status: cơ chế tài khoản gốc của Kdocument.
    // is_active: cơ chế khóa tài khoản CRUD Day24.
    if (
      user.status !== "ACTIVE" ||
      Number(user.is_active) !== 1
    ) {
      return res.status(403).json({
        success: false,
        message: "Tài khoản hiện không thể đăng nhập",
      });
    }

    // [06] Tạo JWT mang phiên bản xác thực.
    const token = jwt.sign(
      {
        userId: user.user_id,
        role: user.role,
        authVersion: Number(user.auth_version),
      },
      process.env.JWT_SECRET,
      {
        expiresIn:
          process.env.JWT_EXPIRES_IN || "1d",
      }
    );

    // [07] Không trả password_hash về frontend.
    return res.status(200).json({
      success: true,
      message: "Đăng nhập thành công",
      data: {
        token,
        user: {
          user_id: user.user_id,
          full_name: user.full_name,
          email: user.email,
          role: user.role,
        },
      },
    });
  } catch (error) {
    console.error(
      "[AUTH LOGIN]",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Không thể xử lý đăng nhập",
    });
  }
};

module.exports = { login };
