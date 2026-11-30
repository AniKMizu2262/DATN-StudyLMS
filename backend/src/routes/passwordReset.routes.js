
"use strict";

// ======================================================
// KDOCUMENT - DAY24 | QUÊN / ĐẶT LẠI MẬT KHẨU
//
// POST /api/auth/password/forgot
//   Gửi OTP đến email đã đăng ký.
//
// POST /api/auth/password/verify
//   Xác minh OTP và cấp reset_token tạm thời.
//
// POST /api/auth/password/reset
//   Đổi mật khẩu, thu hồi JWT cũ và gửi email bảo mật.
//
// LƯU Ý:
// - API công khai, không cần biết mật khẩu cũ.
// - OTP và reset_token đều chỉ được dùng một lần.
// - Không lưu OTP hoặc reset_token nguyên bản ở MySQL.
// - Không gửi mật khẩu qua email.
// ======================================================

const { Router } = require("express");
const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const nodemailer = require("nodemailer");
const { rateLimit } = require("express-rate-limit");
const pool = require("../config/database");

const router = Router();

// ======================================================
// [01] CẤU HÌNH
// ======================================================

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_RE = /^\d{6}$/;
const TOKEN_RE = /^[a-f0-9]{64}$/;

const OTP_MINUTES = 10;
const TOKEN_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const RESEND_SECONDS = 60;

// ======================================================
// [02] CHỐNG SPAM / BRUTE FORCE
// ======================================================

const rateResponse = {
  success: false,
  message:
    "Bạn thao tác quá nhanh. Vui lòng thử lại sau 15 phút.",
};

const forgotLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: rateResponse,
});

const verifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: rateResponse,
});

const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: rateResponse,
});

// ======================================================
// [03] HÀM HỖ TRỢ DỮ LIỆU
// ======================================================

function normalizeEmail(value) {
  return typeof value === "string"
    ? value.trim().toLowerCase()
    : "";
}

function validEmail(email) {
  return (
    email.length <= 254 &&
    EMAIL_RE.test(email)
  );
}

function validPassword(password) {
  return (
    typeof password === "string" &&
    password.length >= 8 &&
    Buffer.byteLength(password, "utf8") <= 72
  );
}

// Kiểm tra cấu hình Gmail SMTP và OTP_SECRET.
function configured() {
  return Boolean(
    process.env.SMTP_HOST &&
    process.env.SMTP_USER &&
    process.env.SMTP_PASS &&
    process.env.OTP_SECRET &&
    process.env.OTP_SECRET.length >= 32
  );
}

function mailTransport() {
  const port = Number(
    process.env.SMTP_PORT || 465
  );

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

// ======================================================
// [04] BĂM OTP VÀ RESET TOKEN
//
// Dùng HMAC-SHA256 và khóa OTP_SECRET.
//
// Có tiền tố "password-reset" để OTP quên mật khẩu
// không thể dùng thay OTP đăng ký tài khoản.
// ======================================================

function otpHash(email, otp) {
  return crypto
    .createHmac(
      "sha256",
      process.env.OTP_SECRET
    )
    .update(`password-reset:otp:${email}:${otp}`)
    .digest("hex");
}

function tokenHash(email, token) {
  return crypto
    .createHmac(
      "sha256",
      process.env.OTP_SECRET
    )
    .update(
      `password-reset:token:${email}:${token}`
    )
    .digest("hex");
}

// So sánh hash theo thời gian cố định.
function safeCompareHex(left, right) {
  if (
    typeof left !== "string" ||
    typeof right !== "string" ||
    !/^[0-9a-f]{64}$/i.test(left) ||
    !/^[0-9a-f]{64}$/i.test(right)
  ) {
    return false;
  }

  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");

  return (
    a.length === b.length &&
    crypto.timingSafeEqual(a, b)
  );
}

// ======================================================
// [05] EMAIL CHỨA OTP
//
// Sử dụng màu tím Kdocument.
// Có cả text và HTML để tương thích ứng dụng email.
// ======================================================

function buildOtpMail(email, code) {
  return {
    from: {
      name: "Kdocument LMS",
      address: process.env.SMTP_USER,
    },

    to: email,

    subject:
      "Kdocument | Mã đặt lại mật khẩu",

    text: [
      "KDOCUMENT LMS",
      "",
      "Bạn vừa yêu cầu đặt lại mật khẩu Kdocument.",
      `Mã OTP của bạn: ${code}`,
      `Mã có hiệu lực trong ${OTP_MINUTES} phút.`,
      "Không chia sẻ mã này với bất kỳ ai.",
      "Nếu không phải bạn yêu cầu, hãy bỏ qua email này.",
    ].join("\n"),

    html: `
      <div style="
        font-family:Arial,sans-serif;
        max-width:520px;
        margin:auto;
        border:1px solid #e9e2f4;
        border-radius:12px;
        overflow:hidden;
      ">
        <div style="
          background:#7957bd;
          color:white;
          padding:22px 26px;
        ">
          <strong style="font-size:21px">
            Kdocument LMS
          </strong>

          <div style="
            font-size:12px;
            margin-top:5px;
          ">
            Khôi phục tài khoản
          </div>
        </div>

        <div style="
          padding:28px;
          color:#29243a;
          line-height:1.65;
        ">
          <h2 style="margin-top:0">
            Đặt lại mật khẩu
          </h2>

          <p>
            Bạn vừa yêu cầu đặt lại mật khẩu
            tài khoản Kdocument.
          </p>

          <div style="
            background:#f4efff;
            text-align:center;
            padding:22px;
            border-radius:10px;
            border:1px solid #e7dcfc;
          ">
            <div style="
              font-size:12px;
              color:#72608e;
            ">
              MÃ XÁC MINH
            </div>

            <strong style="
              font-size:32px;
              letter-spacing:8px;
              color:#6843ac;
            ">
              ${code}
            </strong>
          </div>

          <p>
            Mã có hiệu lực trong
            <b>${OTP_MINUTES} phút</b>.
          </p>

          <p style="
            font-size:12px;
            color:#766e83;
          ">
            Nếu bạn không yêu cầu,
            hãy bỏ qua email này.
            Không chia sẻ OTP với bất kỳ ai.
          </p>
        </div>
      </div>
    `,
  };
}

// ======================================================
// [06] EMAIL THÔNG BÁO MẬT KHẨU ĐÃ ĐỔI
//
// Gửi sau khi MySQL commit thành công.
//
// Không gửi mật khẩu mới, OTP hoặc reset_token.
// ======================================================

function buildChangedMail(email) {
  const changedAt = new Date().toLocaleString(
    "vi-VN",
    {
      timeZone: "Asia/Ho_Chi_Minh",
      hour12: false,
    }
  );

  return {
    from: {
      name: "Kdocument Security",
      address: process.env.SMTP_USER,
    },

    to: email,

    subject:
      "Kdocument | Mật khẩu tài khoản đã được thay đổi",

    text: [
      "KDOCUMENT - THÔNG BÁO BẢO MẬT",
      "",
      "Mật khẩu tài khoản Kdocument của bạn đã được thay đổi thành công.",
      `Thời điểm: ${changedAt} (giờ Việt Nam).`,
      "Các phiên đăng nhập cũ đã hết hiệu lực.",
      "Nếu bạn không thực hiện thay đổi này, hãy liên hệ quản trị viên ngay.",
      "Email tự động. Không chứa mật khẩu hoặc OTP.",
    ].join("\n"),

    html: `
      <div style="
        font-family:Arial,sans-serif;
        max-width:520px;
        margin:auto;
        border:1px solid #e9e2f4;
        border-radius:12px;
        overflow:hidden;
      ">
        <div style="
          background:#7957bd;
          color:white;
          padding:22px 26px;
        ">
          <strong style="font-size:21px">
            Kdocument LMS
          </strong>

          <div style="
            font-size:12px;
            margin-top:5px;
          ">
            Thông báo bảo mật
          </div>
        </div>

        <div style="
          padding:28px;
          color:#29243a;
          line-height:1.7;
        ">
          <h2 style="
            color:#237a49;
            margin-top:0;
          ">
            Mật khẩu đã được thay đổi
          </h2>

          <p>
            Mật khẩu tài khoản Kdocument
            của bạn đã được đặt lại thành công.
          </p>

          <p>
            <b>Thời điểm:</b>
            ${changedAt} (giờ Việt Nam).
          </p>

          <p>
            Tất cả phiên đăng nhập cũ
            đã hết hiệu lực.
          </p>

          <div style="
            background:#fff4eb;
            border:1px solid #f5d5b4;
            border-radius:9px;
            padding:14px;
            font-size:13px;
          ">
            <b>Không phải bạn?</b>
            Hãy liên hệ quản trị viên
            Kdocument ngay để được hỗ trợ
            bảo vệ tài khoản.
          </div>

          <p style="
            font-size:12px;
            color:#777;
          ">
            Đây là email tự động.
            Kdocument không gửi mật khẩu mới qua email.
          </p>
        </div>
      </div>
    `,
  };
}

// ======================================================
// [07] PHẢN HỒI CHUNG KHI YÊU CẦU OTP
//
// Luôn trả thông báo giống nhau nếu email không có
// tài khoản, tài khoản bị khóa hoặc đang cooldown.
//
// Tránh để người ngoài dò email đã đăng ký.
// ======================================================

function forgotOk(res) {
  return res.status(200).json({
    success: true,
    message:
      "Nếu email đã đăng ký và tài khoản đang hoạt động, " +
      "mã xác minh sẽ được gửi. Hãy kiểm tra cả thư rác.",
  });
}

// ======================================================
// [08] GỬI OTP QUÊN MẬT KHẨU
//
// POST /api/auth/password/forgot
// ======================================================

router.post(
  "/password/forgot",
  forgotLimiter,
  async (req, res) => {
    const email = normalizeEmail(
      req.body?.email
    );

    if (!validEmail(email)) {
      return res.status(400).json({
        success: false,
        message: "Vui lòng nhập email hợp lệ.",
      });
    }

    if (!configured()) {
      return res.status(503).json({
        success: false,
        message:
          "Hệ thống gửi email chưa được cấu hình.",
      });
    }

    try {
      // [08.1] Chỉ gửi tới tài khoản đang hoạt động.
      const [users] = await pool.query(
        `SELECT user_id
         FROM users
         WHERE email = ?
           AND status = 'ACTIVE'
           AND is_active = 1
         LIMIT 1`,
        [email]
      );

      if (users.length === 0) {
        return forgotOk(res);
      }

      // [08.2] Kiểm tra lần gửi OTP trước.
      const [previous] = await pool.query(
        `SELECT
           TIMESTAMPDIFF(
             SECOND,
             last_sent_at,
             UTC_TIMESTAMP()
           ) AS elapsed
         FROM password_reset_requests
         WHERE email = ?
         LIMIT 1`,
        [email]
      );

      if (
        previous.length > 0 &&
        Number(previous[0].elapsed) <
          RESEND_SECONDS
      ) {
        return forgotOk(res);
      }

      // [08.3] Sinh OTP và chỉ lưu HMAC.
      const otp = crypto
        .randomInt(0, 1000000)
        .toString()
        .padStart(6, "0");

      const hashedOtp = otpHash(email, otp);

      // [08.4] Tạo/cập nhật yêu cầu đang chờ.
      //
      // Gửi OTP mới sẽ hủy OTP và reset_token cũ.
      await pool.query(
        `INSERT INTO password_reset_requests (
           email,
           otp_hash,
           expires_at,
           attempts,
           last_sent_at,
           reset_token_hash,
           reset_token_expires_at
         )
         VALUES (
           ?,
           ?,
           DATE_ADD(
             UTC_TIMESTAMP(),
             INTERVAL 10 MINUTE
           ),
           0,
           UTC_TIMESTAMP(),
           NULL,
           NULL
         )
         ON DUPLICATE KEY UPDATE
           otp_hash = VALUES(otp_hash),
           expires_at = VALUES(expires_at),
           attempts = 0,
           last_sent_at = UTC_TIMESTAMP(),
           reset_token_hash = NULL,
           reset_token_expires_at = NULL`,
        [email, hashedOtp]
      );

      // [08.5] Gửi OTP tới Gmail.
      try {
        await mailTransport().sendMail(
          buildOtpMail(email, otp)
        );
      } catch (mailError) {
        console.error(
          "[FORGOT MAIL]",
          mailError.message
        );

        // Chỉ xóa đúng OTP vừa tạo nếu gửi thất bại.
        await pool.query(
          `DELETE FROM password_reset_requests
           WHERE email = ?
             AND otp_hash = ?`,
          [email, hashedOtp]
        );
      }

      return forgotOk(res);
    } catch (error) {
      console.error(
        "[FORGOT PASSWORD]",
        error.message
      );

      return res.status(500).json({
        success: false,
        message:
          "Không thể xử lý yêu cầu khôi phục tài khoản.",
      });
    }
  }
);

// ======================================================
// [09] XÁC MINH OTP
//
// POST /api/auth/password/verify
//
// OTP đúng không đổi mật khẩu ngay.
// Backend cấp reset_token ngẫu nhiên để dùng ở bước sau.
// ======================================================

router.post(
  "/password/verify",
  verifyLimiter,
  async (req, res) => {
    const email = normalizeEmail(
      req.body?.email
    );

    const otp = req.body?.otp;

    if (
      !validEmail(email) ||
      typeof otp !== "string" ||
      !OTP_RE.test(otp)
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Email hoặc mã OTP không hợp lệ.",
      });
    }

    if (!configured()) {
      return res.status(503).json({
        success: false,
        message:
          "Hệ thống xác minh chưa được cấu hình.",
      });
    }

    let conn;

    try {
      // [09.1] Bắt đầu transaction MySQL.
      conn = await pool.getConnection();
      await conn.beginTransaction();

      // Khóa yêu cầu để tránh dùng OTP hai lần.
      const [rows] = await conn.query(
        `SELECT
           otp_hash,
           attempts,
           expires_at > UTC_TIMESTAMP()
             AS otp_valid
         FROM password_reset_requests
         WHERE email = ?
         FOR UPDATE`,
        [email]
      );

      if (rows.length === 0) {
        await conn.rollback();

        return res.status(400).json({
          success: false,
          message:
            "OTP không hợp lệ hoặc đã hết hạn.",
        });
      }

      const row = rows[0];

      // [09.2] Kiểm tra OTP còn hạn.
      if (
        !row.otp_hash ||
        Number(row.otp_valid) !== 1
      ) {
        await conn.rollback();

        return res.status(410).json({
          success: false,
          message:
            "OTP đã hết hạn hoặc đã được sử dụng.",
        });
      }

      // [09.3] Khóa nếu nhập sai quá nhiều.
      if (Number(row.attempts) >= MAX_ATTEMPTS) {
        await conn.rollback();

        return res.status(429).json({
          success: false,
          message:
            "Đã nhập sai quá 5 lần. Hãy yêu cầu mã mới.",
        });
      }

      // [09.4] OTP sai: tăng attempts.
      if (
        !safeCompareHex(
          otpHash(email, otp),
          row.otp_hash
        )
      ) {
        await conn.query(
          `UPDATE password_reset_requests
           SET attempts = attempts + 1
           WHERE email = ?`,
          [email]
        );

        await conn.commit();

        return res.status(400).json({
          success: false,
          message: "Mã OTP không chính xác.",
        });
      }

      // [09.5] OTP đúng: cấp vé reset 32 byte.
      const resetToken = crypto
        .randomBytes(32)
        .toString("hex");

      const hashedToken = tokenHash(
        email,
        resetToken
      );

      // OTP không còn dùng được kể từ bước này.
      await conn.query(
        `UPDATE password_reset_requests
         SET
           otp_hash = NULL,
           reset_token_hash = ?,
           reset_token_expires_at =
             DATE_ADD(
               UTC_TIMESTAMP(),
               INTERVAL 10 MINUTE
             )
         WHERE email = ?`,
        [hashedToken, email]
      );

      await conn.commit();

      // Trả vé một lần để mở form đặt mật khẩu.
      // Không lưu vé này trong localStorage.
      return res.json({
        success: true,
        message:
          "OTP hợp lệ. Hãy đặt mật khẩu mới.",
        data: {
          reset_token: resetToken,
        },
      });
    } catch (error) {
      if (conn) {
        try {
          await conn.rollback();
        } catch {
          // Giữ lỗi gốc.
        }
      }

      console.error(
        "[VERIFY RESET OTP]",
        error.message
      );

      return res.status(500).json({
        success: false,
        message: "Không thể xác minh OTP.",
      });
    } finally {
      if (conn) {
        conn.release();
      }
    }
  }
);

// ======================================================
// [10] ĐẶT MẬT KHẨU MỚI
//
// POST /api/auth/password/reset
//
// Bước xử lý:
// 1. Kiểm tra reset_token còn hạn.
// 2. Băm mật khẩu mới bằng bcrypt.
// 3. Cập nhật password_hash.
// 4. Tăng auth_version để thu hồi JWT cũ.
// 5. Xóa reset_token đã dùng.
// 6. Commit transaction.
// 7. Gửi email thông báo thay đổi mật khẩu.
// ======================================================

router.post(
  "/password/reset",
  resetLimiter,
  async (req, res) => {
    const email = normalizeEmail(
      req.body?.email
    );

    const resetToken = req.body?.reset_token;
    const newPassword = req.body?.new_password;

    if (
      !validEmail(email) ||
      typeof resetToken !== "string" ||
      !TOKEN_RE.test(resetToken) ||
      !validPassword(newPassword)
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Thông tin đặt lại không hợp lệ. " +
          "Mật khẩu cần ít nhất 8 ký tự, tối đa 72 byte.",
      });
    }

    if (!configured()) {
      return res.status(503).json({
        success: false,
        message:
          "Hệ thống xác minh chưa được cấu hình.",
      });
    }

    let conn;

    try {
      // [10.1] Bắt đầu transaction.
      conn = await pool.getConnection();
      await conn.beginTransaction();

      // [10.2] Khóa và kiểm tra reset_token.
      const [rows] = await conn.query(
        `SELECT
           reset_token_hash,
           reset_token_expires_at > UTC_TIMESTAMP()
             AS token_valid
         FROM password_reset_requests
         WHERE email = ?
         FOR UPDATE`,
        [email]
      );

      if (
        rows.length === 0 ||
        Number(rows[0].token_valid) !== 1 ||
        !safeCompareHex(
          tokenHash(email, resetToken),
          rows[0].reset_token_hash
        )
      ) {
        await conn.rollback();

        return res.status(400).json({
          success: false,
          message:
            "Phiên đặt lại mật khẩu không hợp lệ " +
            "hoặc đã hết hạn. Vui lòng thực hiện lại.",
        });
      }

      // [10.3] Băm mật khẩu mới.
      const newHash = await bcrypt.hash(
        newPassword,
        12
      );

      // [10.4] Đổi mật khẩu và thu hồi JWT cũ.
      const [updated] = await conn.query(
        `UPDATE users
         SET
           password_hash = ?,
           auth_version = auth_version + 1
         WHERE email = ?
           AND status = 'ACTIVE'
           AND is_active = 1`,
        [newHash, email]
      );

      if (updated.affectedRows !== 1) {
        await conn.rollback();

        return res.status(403).json({
          success: false,
          message:
            "Tài khoản hiện không thể đặt lại mật khẩu.",
        });
      }

      // [10.5] Xóa vé reset sau khi dùng.
      await conn.query(
        `DELETE FROM password_reset_requests
         WHERE email = ?`,
        [email]
      );

      // [10.6] Lưu toàn bộ thay đổi.
      await conn.commit();

      // [10.7] Gửi email bảo mật.
      //
      // Nếu SMTP lỗi thì mật khẩu vẫn đã đổi.
      // Không rollback transaction đã hoàn tất.
      try {
        await mailTransport().sendMail(
          buildChangedMail(email)
        );
      } catch (mailError) {
        console.error(
          "[PASSWORD CHANGED MAIL]",
          mailError.message
        );
      }

      return res.json({
        success: true,
        message:
          "Mật khẩu đã được thay đổi. " +
          "Bạn có thể đăng nhập bằng mật khẩu mới.",
      });
    } catch (error) {
      if (conn) {
        try {
          await conn.rollback();
        } catch {
          // Giữ lỗi gốc.
        }
      }

      console.error(
        "[RESET PASSWORD]",
        error.message
      );

      return res.status(500).json({
        success: false,
        message: "Không thể đặt lại mật khẩu.",
      });
    } finally {
      if (conn) {
        conn.release();
      }
    }
  }
);

module.exports = router;
