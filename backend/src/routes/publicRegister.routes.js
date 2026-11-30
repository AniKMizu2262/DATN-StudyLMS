
"use strict";

// ======================================================
// KDOCUMENT | DAY24 - ĐĂNG KÝ SINH VIÊN QUA EMAIL OTP
//
// POST /api/auth/register
//   Kiểm tra thông tin -> tạo OTP -> lưu hồ sơ chờ
//   -> gửi OTP qua Gmail SMTP.
//
// POST /api/auth/register/verify
//   Kiểm tra OTP -> tạo tài khoản STUDENT
//   -> xóa hồ sơ chờ.
//
// NGUYÊN TẮC BẢO MẬT:
// - Không tạo user trước khi xác minh email.
// - Không nhận role/is_active từ người đăng ký.
// - Không lưu OTP dạng rõ trong database.
// - Không in OTP trong log hoặc trả mã qua API.
// ======================================================

const { Router } = require("express");
const bcrypt = require("bcryptjs");
const crypto = require("node:crypto");
const nodemailer = require("nodemailer");
const { rateLimit } = require("express-rate-limit");

const pool = require("../config/database");

const router = Router();

// ======================================================
// [01] HẰNG SỐ CẤU HÌNH
// ======================================================

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_RE = /^\d{6}$/;

// Thời gian hiệu lực OTP: 10 phút.
const OTP_EXPIRES_MINUTES = 10;

// Một mã OTP được nhập sai tối đa 5 lần.
const OTP_MAX_ATTEMPTS = 5;

// Hai lần gửi OTP tới cùng email cách nhau 60 giây.
const OTP_RESEND_SECONDS = 60;

// ======================================================
// [02] CHỐNG SPAM REQUEST
//
// Giới hạn số lần gọi API theo địa chỉ IP.
//
// Ngoài giới hạn này, database còn kiểm tra khoảng
// cách giữa hai lần gửi OTP tới cùng một email.
// ======================================================

const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,

  standardHeaders: "draft-7",
  legacyHeaders: false,

  message: {
    success: false,
    message:
      "Gửi OTP quá nhiều lần. Hãy thử lại sau 15 phút.",
  },
});

const verifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,

  standardHeaders: "draft-7",
  legacyHeaders: false,

  message: {
    success: false,
    message:
      "Nhập OTP quá nhiều lần. Hãy thử lại sau.",
  },
});

// ======================================================
// [03] KIỂM TRA DỮ LIỆU VÀ CẤU HÌNH
// ======================================================

// Chuẩn hóa email trước khi kiểm tra hoặc lưu MySQL.
function normalizeEmail(value) {
  return typeof value === "string"
    ? value.trim().toLowerCase()
    : "";
}

// Kiểm tra định dạng email cơ bản.
function validEmail(email) {
  return (
    email.length <= 254 &&
    EMAIL_RE.test(email)
  );
}

// Kiểm tra các biến môi trường cần thiết cho OTP.
//
// Nếu chưa cấu hình SMTP hoặc OTP_SECRET,
// API sẽ báo lỗi thay vì tạo đăng ký không thể xác minh.
function smtpConfigured() {
  return Boolean(
    process.env.SMTP_HOST &&
    process.env.SMTP_USER &&
    process.env.SMTP_PASS &&
    process.env.OTP_SECRET &&
    process.env.OTP_SECRET.length >= 32
  );
}

// ======================================================
// [04] TẠO VÀ KIỂM TRA OTP
//
// OTP gồm 6 chữ số, sinh ngẫu nhiên bằng crypto.
//
// Không lưu mã OTP gốc vào MySQL.
// Thay vào đó lưu HMAC-SHA256 của email và OTP,
// sử dụng khóa bí mật OTP_SECRET trong .env.
//
// timingSafeEqual dùng để so sánh hash.
// ======================================================

function makeOtp() {
  return crypto
    .randomInt(0, 1000000)
    .toString()
    .padStart(6, "0");
}

function hashOtp(email, code) {
  return crypto
    .createHmac(
      "sha256",
      process.env.OTP_SECRET
    )
    .update(`${email}:${code}`)
    .digest("hex");
}

function otpMatches(email, code, storedHash) {
  const actual = Buffer.from(
    hashOtp(email, code),
    "hex"
  );

  const expected = Buffer.from(
    storedHash,
    "hex"
  );

  return (
    actual.length === expected.length &&
    crypto.timingSafeEqual(
      actual,
      expected
    )
  );
}

// ======================================================
// [05] CẤU HÌNH GMAIL SMTP
//
// SMTP_HOST: smtp.gmail.com
// SMTP_PORT: 465
// SMTP_USER: Gmail gửi OTP
// SMTP_PASS: App Password của Google
//
// Cổng 465 dùng TLS ngay khi kết nối.
// ======================================================

function createMailTransport() {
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
// [06] TẠO NỘI DUNG EMAIL OTP
//
// Đây là phần giao diện email Kdocument.
//
// - subject: Tiêu đề email.
// - text: Dành cho ứng dụng email không hỗ trợ HTML.
// - html: Email HTML có màu sắc và bố cục.
//
// Không dùng hình ảnh hoặc liên kết bên ngoài.
// HTML chỉ chèn OTP 6 chữ số do server tạo.
// ======================================================

function buildOtpMail(email, otp) {
  return {
    // Tên người gửi được hiển thị trong Gmail.
    from: {
      name: "Kdocument LMS",
      address: process.env.SMTP_USER,
    },

    // Email nhận OTP.
    to: email,

    // Tiêu đề email.
    subject:
      "Kdocument | Mã xác minh đăng ký",

    // --------------------------------------------------
    // [06.1] PHIÊN BẢN VĂN BẢN THUẦN
    // --------------------------------------------------

    text: [
      "KDOCUMENT LMS",
      "",
      "Xin chào,",
      "Bạn đang xác minh email để đăng ký tài khoản Kdocument.",
      "",
      `Mã xác minh của bạn: ${otp}`,
      `Mã có hiệu lực trong ${OTP_EXPIRES_MINUTES} phút.`,
      "Không chia sẻ mã này với bất kỳ ai.",
      "",
      "Nếu bạn không yêu cầu đăng ký, hãy bỏ qua email này.",
      "",
      "Kdocument LMS - Hệ thống quản lý học tập",
    ].join("\n"),

    // --------------------------------------------------
    // [06.2] PHIÊN BẢN HTML
    //
    // Sử dụng CSS inline vì Gmail và nhiều ứng dụng
    // email không hỗ trợ đầy đủ stylesheet bên ngoài.
    // --------------------------------------------------

    html: `
      <!doctype html>
      <html lang="vi">
        <head>
          <meta charset="utf-8">
        </head>

        <body style="
          margin: 0;
          padding: 24px;
          background: #f5f3f9;
          font-family: Arial, Helvetica, sans-serif;
          color: #29243a;
        ">
          <div style="
            max-width: 520px;
            margin: 0 auto;
            background: #ffffff;
            border: 1px solid #e9e3f2;
            border-radius: 14px;
            overflow: hidden;
          ">

            <!-- HEADER KDOCUMENT -->

            <div style="
              background: #7957bd;
              padding: 20px 26px;
              color: #ffffff;
            ">
              <div style="
                font-size: 20px;
                font-weight: bold;
              ">
                Kdocument LMS
              </div>

              <div style="
                font-size: 12px;
                margin-top: 5px;
              ">
                Hệ thống quản lý học tập
              </div>
            </div>

            <!-- NỘI DUNG XÁC MINH -->

            <div style="
              padding: 26px;
              line-height: 1.65;
              font-size: 14px;
            ">
              <h2 style="
                margin: 0 0 12px;
                font-size: 20px;
                color: #312547;
              ">
                Xác minh email đăng ký
              </h2>

              <p>Xin chào,</p>

              <p>
                Hãy nhập mã dưới đây để hoàn tất
                việc tạo tài khoản sinh viên
                trên Kdocument.
              </p>

              <!-- MÃ OTP -->

              <div style="
                margin: 24px 0;
                padding: 21px 12px;
                text-align: center;
                background: #f4efff;
                border: 1px solid #e7dcfc;
                border-radius: 10px;
              ">

                <div style="
                  font-size: 11px;
                  letter-spacing: 1px;
                  color: #6d6183;
                ">
                  MÃ XÁC MINH
                </div>

                <div style="
                  margin-top: 8px;
                  font-size: 32px;
                  font-weight: bold;
                  letter-spacing: 8px;
                  color: #6843ac;
                ">
                  ${otp}
                </div>
              </div>

              <!-- THỜI HẠN VÀ LƯU Ý -->

              <p>
                Mã có hiệu lực trong
                <strong>
                  ${OTP_EXPIRES_MINUTES} phút
                </strong>.
                Không chia sẻ mã này với bất kỳ ai.
              </p>

              <p style="
                color: #777084;
                font-size: 12px;
              ">
                Nếu bạn không yêu cầu đăng ký
                tài khoản, có thể bỏ qua email này.
              </p>
            </div>

            <!-- FOOTER EMAIL -->

            <div style="
              padding: 14px 26px;
              border-top: 1px solid #eee9f5;
              color: #878193;
              font-size: 11px;
            ">
              Đây là thư xác minh tự động
              từ Kdocument LMS.
            </div>

          </div>
        </body>
      </html>
    `,
  };
}

// ======================================================
// [07] GỬI OTP ĐĂNG KÝ
//
// POST /api/auth/register
//
// QUY TRÌNH:
// 1. Nhận họ tên, email và mật khẩu.
// 2. Kiểm tra dữ liệu đầu vào.
// 3. Từ chối email đã được đăng ký.
// 4. Kiểm tra giới hạn gửi lại OTP.
// 5. Sinh OTP và băm mật khẩu.
// 6. Lưu thông tin vào pending_registrations.
// 7. Gửi email OTP qua SMTP.
//
// LƯU Ý:
// Chưa tạo bản ghi trong bảng users ở bước này.
// ======================================================

router.post(
  "/register",
  registerLimiter,
  async (req, res) => {
    const fullName =
      typeof req.body?.full_name === "string"
        ? req.body.full_name.trim()
        : "";

    const email = normalizeEmail(
      req.body?.email
    );

    const password = req.body?.password;

    // --------------------------------------------------
    // [07.1] KIỂM TRA HỌ TÊN
    // --------------------------------------------------

    if (
      fullName.length < 2 ||
      fullName.length > 100
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Họ tên phải từ 2 đến 100 ký tự.",
      });
    }

    // --------------------------------------------------
    // [07.2] KIỂM TRA EMAIL
    // --------------------------------------------------

    if (!validEmail(email)) {
      return res.status(400).json({
        success: false,
        message: "Email không hợp lệ.",
      });
    }

    // --------------------------------------------------
    // [07.3] KIỂM TRA MẬT KHẨU
    // --------------------------------------------------

    if (
      typeof password !== "string" ||
      password.length < 8 ||
      Buffer.byteLength(password, "utf8") > 72
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Mật khẩu cần ít nhất 8 ký tự, tối đa 72 byte.",
      });
    }

    // --------------------------------------------------
    // [07.4] KIỂM TRA SMTP
    // --------------------------------------------------

    if (!smtpConfigured()) {
      return res.status(503).json({
        success: false,
        message:
          "Hệ thống gửi OTP chưa được cấu hình.",
      });
    }

    try {
      // ------------------------------------------------
      // [07.5] KIỂM TRA EMAIL ĐÃ ĐĂNG KÝ
      // ------------------------------------------------

      const [existing] = await pool.query(
        `SELECT user_id
         FROM users
         WHERE email = ?
         LIMIT 1`,
        [email]
      );

      if (existing.length > 0) {
        return res.status(409).json({
          success: false,
          message: "Email đã được đăng ký.",
        });
      }

      // ------------------------------------------------
      // [07.6] KIỂM TRA COOLDOWN GỬI OTP
      // ------------------------------------------------

      const [pending] = await pool.query(
        `SELECT
           TIMESTAMPDIFF(
             SECOND,
             last_sent_at,
             UTC_TIMESTAMP()
           ) AS seconds_since
         FROM pending_registrations
         WHERE email = ?
         LIMIT 1`,
        [email]
      );

      if (
        pending.length > 0 &&
        Number(pending[0].seconds_since) <
          OTP_RESEND_SECONDS
      ) {
        return res.status(429).json({
          success: false,
          message:
            "Vui lòng đợi 60 giây trước khi gửi mã mới.",
        });
      }

      // ------------------------------------------------
      // [07.7] TẠO OTP VÀ BĂM MẬT KHẨU
      // ------------------------------------------------

      const otp = makeOtp();
      const otpHash = hashOtp(email, otp);

      const passwordHash = await bcrypt.hash(
        password,
        12
      );

      // ------------------------------------------------
      // [07.8] LƯU ĐĂNG KÝ CHỜ XÁC MINH
      //
      // Nếu email đã có yêu cầu chờ trước đó,
      // cập nhật OTP mới và đưa attempts về 0.
      // ------------------------------------------------

      await pool.query(
        `INSERT INTO pending_registrations (
           email,
           full_name,
           password_hash,
           otp_hash,
           expires_at,
           attempts,
           last_sent_at
         )
         VALUES (
           ?, ?, ?, ?,
           DATE_ADD(
             UTC_TIMESTAMP(),
             INTERVAL 10 MINUTE
           ),
           0,
           UTC_TIMESTAMP()
         )
         ON DUPLICATE KEY UPDATE
           full_name = VALUES(full_name),
           password_hash = VALUES(password_hash),
           otp_hash = VALUES(otp_hash),
           expires_at = VALUES(expires_at),
           attempts = 0,
           last_sent_at = UTC_TIMESTAMP()`,
        [
          email,
          fullName,
          passwordHash,
          otpHash,
        ]
      );

      // ------------------------------------------------
      // [07.9] GỬI EMAIL OTP
      //
      // buildOtpMail() tạo cả nội dung text và HTML.
      // Không ghi mã OTP vào console.
      // ------------------------------------------------

      try {
        const transporter =
          createMailTransport();

        await transporter.sendMail(
          buildOtpMail(email, otp)
        );
      } catch (mailError) {
        console.error(
          "[REGISTER EMAIL]",
          mailError.message
        );

        // Nếu gửi email thất bại, xóa đúng bản
        // OTP vừa tạo để người dùng có thể thử lại.
        await pool.query(
          `DELETE FROM pending_registrations
           WHERE email = ?
             AND otp_hash = ?`,
          [email, otpHash]
        );

        return res.status(502).json({
          success: false,
          message:
            "Không gửi được email OTP. " +
            "Hãy kiểm tra cấu hình SMTP.",
        });
      }

      // ------------------------------------------------
      // [07.10] PHẢN HỒI THÀNH CÔNG
      //
      // Không trả mã OTP cho frontend.
      // ------------------------------------------------

      return res.status(202).json({
        success: true,
        message:
          "Đã gửi OTP đến email. " +
          "Vui lòng kiểm tra hộp thư.",
        data: {
          email,
          expires_in_seconds:
            OTP_EXPIRES_MINUTES * 60,
        },
      });
    } catch (error) {
      console.error(
        "[REGISTER]",
        error.message
      );

      return res.status(500).json({
        success: false,
        message:
          "Không thể bắt đầu đăng ký.",
      });
    }
  }
);

// ======================================================
// [08] XÁC MINH OTP VÀ TẠO TÀI KHOẢN
//
// POST /api/auth/register/verify
//
// QUY TRÌNH:
// 1. Kiểm tra email và OTP.
// 2. Mở transaction MySQL.
// 3. Khóa bản đăng ký bằng FOR UPDATE.
// 4. Kiểm tra hạn sử dụng và số lần nhập sai.
// 5. Đối chiếu HMAC của OTP.
// 6. Nếu đúng, tạo user STUDENT.
// 7. Xóa bản đăng ký chờ.
// 8. Commit transaction.
//
// Frontend sau đó gọi /api/auth/login để tự
// đăng nhập và chuyển vào Dashboard.
// ======================================================

router.post(
  "/register/verify",
  verifyLimiter,
  async (req, res) => {
    const email = normalizeEmail(
      req.body?.email
    );

    const otp = req.body?.otp;

    // --------------------------------------------------
    // [08.1] KIỂM TRA DỮ LIỆU OTP
    // --------------------------------------------------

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

    if (!smtpConfigured()) {
      return res.status(503).json({
        success: false,
        message:
          "Hệ thống xác minh chưa được cấu hình.",
      });
    }

    let conn;

    try {
      // ------------------------------------------------
      // [08.2] BẮT ĐẦU TRANSACTION
      // ------------------------------------------------

      conn = await pool.getConnection();
      await conn.beginTransaction();

      // ------------------------------------------------
      // [08.3] KHÓA BẢN ĐĂNG KÝ CHỜ
      //
      // FOR UPDATE giúp hai request xác minh đồng thời
      // không thể tạo hai tài khoản từ cùng một OTP.
      // ------------------------------------------------

      const [pending] = await conn.query(
        `SELECT
           email,
           full_name,
           password_hash,
           otp_hash,
           attempts,
           expires_at > UTC_TIMESTAMP()
             AS is_valid
         FROM pending_registrations
         WHERE email = ?
         FOR UPDATE`,
        [email]
      );

      if (pending.length === 0) {
        await conn.rollback();

        return res.status(400).json({
          success: false,
          message:
            "Không tìm thấy yêu cầu đăng ký. " +
            "Vui lòng gửi lại OTP.",
        });
      }

      const row = pending[0];

      // ------------------------------------------------
      // [08.4] KIỂM TRA OTP HẾT HẠN
      // ------------------------------------------------

      if (Number(row.is_valid) !== 1) {
        await conn.rollback();

        return res.status(410).json({
          success: false,
          message:
            "OTP đã hết hạn. Vui lòng gửi mã mới.",
        });
      }

      // ------------------------------------------------
      // [08.5] GIỚI HẠN SỐ LẦN NHẬP SAI
      // ------------------------------------------------

      if (
        Number(row.attempts) >=
        OTP_MAX_ATTEMPTS
      ) {
        await conn.rollback();

        return res.status(429).json({
          success: false,
          message:
            "Đã vượt quá số lần nhập sai. " +
            "Vui lòng yêu cầu OTP mới.",
        });
      }

      // ------------------------------------------------
      // [08.6] KIỂM TRA OTP
      // ------------------------------------------------

      const correct = otpMatches(
        email,
        otp,
        row.otp_hash
      );

      if (!correct) {
        // Tăng attempts và ghi lại trong database.
        await conn.query(
          `UPDATE pending_registrations
           SET attempts = attempts + 1
           WHERE email = ?`,
          [email]
        );

        await conn.commit();

        return res.status(400).json({
          success: false,
          message:
            "OTP không đúng. " +
            "Vui lòng kiểm tra lại.",
        });
      }

      // ------------------------------------------------
      // [08.7] OTP ĐÚNG: TẠO TÀI KHOẢN STUDENT
      //
      // Vai trò và trạng thái được gán cố định ở SQL.
      // Không lấy chúng từ request người dùng.
      // ------------------------------------------------

      const [result] = await conn.query(
        `INSERT INTO users (
           full_name,
           email,
           password_hash,
           role,
           is_active
         )
         VALUES (?, ?, ?, 'STUDENT', 1)`,
        [
          row.full_name,
          email,
          row.password_hash,
        ]
      );

      // ------------------------------------------------
      // [08.8] XÓA OTP SAU KHI SỬ DỤNG
      //
      // Mã chỉ được sử dụng một lần.
      // ------------------------------------------------

      await conn.query(
        `DELETE FROM pending_registrations
         WHERE email = ?`,
        [email]
      );

      // ------------------------------------------------
      // [08.9] HOÀN THÀNH TRANSACTION
      // ------------------------------------------------

      await conn.commit();

      return res.status(201).json({
        success: true,
        message:
          "Xác minh thành công. Tài khoản đã được tạo.",
        data: {
          user_id: result.insertId,
          email,
          role: "STUDENT",
        },
      });
    } catch (error) {
      if (conn) {
        try {
          await conn.rollback();
        } catch {
          // Giữ lỗi gốc để xử lý bên dưới.
        }
      }

      if (error?.code === "ER_DUP_ENTRY") {
        return res.status(409).json({
          success: false,
          message:
            "Email này đã có tài khoản.",
        });
      }

      console.error(
        "[VERIFY OTP]",
        error.message
      );

      return res.status(500).json({
        success: false,
        message:
          "Không thể xác minh OTP.",
      });
    } finally {
      if (conn) {
        conn.release();
      }
    }
  }
);

// ======================================================
// [09] EXPORT ROUTER
//
// server.js mount router này tại /api/auth.
// ======================================================

module.exports = router;
