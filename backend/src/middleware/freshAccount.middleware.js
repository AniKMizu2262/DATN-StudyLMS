
"use strict";

const pool = require("../config/database");
const verifyToken = require("./auth.middleware");

// DAY24 - Kiểm tra trạng thái và quyền hiện tại.
// Chạy trước các router /api/*.
//
// Không yêu cầu JWT với endpoint công khai.
// Với request có Bearer JWT, dùng middleware
// xác thực hiện có để kiểm tra token.

module.exports = (req, res, next) => {
  const authorization = req.headers.authorization;

  if (
    !authorization ||
    !/^Bearer\s+/i.test(authorization)
  ) {
    return next();
  }

  try {
    const verificationResult = verifyToken(
      req,
      res,
      () => {
        void (async () => {
          try {
            const userId = Number(
              req.user?.userId
            );

            const jwtRole = req.user?.role;

            if (
              !Number.isSafeInteger(userId) ||
              userId <= 0 ||
              !jwtRole
            ) {
              return res.status(401).json({
                success: false,
                message:
                  "Phiên đăng nhập không hợp lệ.",
              });
            }

            const [rows] = await pool.query(
              `SELECT role, is_active
               FROM users
               WHERE user_id = ?
               LIMIT 1`,
              [userId]
            );

            if (
              rows.length === 0 ||
              Number(rows[0].is_active) !== 1
            ) {
              return res.status(401).json({
                success: false,
                message:
                  "Tài khoản không còn hoạt động. Vui lòng đăng nhập lại.",
              });
            }

            if (rows[0].role !== jwtRole) {
              return res.status(401).json({
                success: false,
                message:
                  "Vai trò đã thay đổi. Vui lòng đăng nhập lại.",
              });
            }

            next();
          } catch (error) {
            next(error);
          }
        })();
      }
    );

    if (
      verificationResult &&
      typeof verificationResult.catch === "function"
    ) {
      verificationResult.catch(next);
    }
  } catch (error) {
    next(error);
  }
};
