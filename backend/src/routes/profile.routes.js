
"use strict";

// ======================================================
// KDOCUMENT | DAY25 - HỒ SƠ / BẢO MẬT
//
// GET    /api/profile/avatar
// PUT    /api/profile/avatar
// DELETE /api/profile/avatar
// PATCH  /api/profile/password
//
// Ảnh được xử lý bởi sharp và lưu trong users.
// Không công khai ảnh; chỉ chủ tài khoản lấy ảnh qua JWT.
// ======================================================

const { Router } = require("express");
const multer = require("multer");
const sharp = require("sharp");
const bcrypt = require("bcryptjs");
const nodemailer = require("nodemailer");
const { rateLimit } = require("express-rate-limit");

const pool = require("../config/database");
const verifyToken = require("../middleware/auth.middleware");

const router = Router();

// [01] Tất cả API profile đều phải xác thực.
router.use(verifyToken);

// ======================================================
// [02] UPLOAD ẢNH
// ======================================================

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

// Multer giữ file tạm trong RAM.
// Không lưu file gốc vào ổ cứng.
const uploader = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_AVATAR_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, callback) => {
    if (!ALLOWED_IMAGE_TYPES.has(file.mimetype)) {
      return callback(
        new Error("Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.")
      );
    }

    return callback(null, true);
  },
}).single("avatar");

// Chuyển lỗi upload thành phản hồi JSON.
function uploadAvatar(req, res, next) {
  uploader(req, res, (err) => {
    if (!err) return next();

    return res.status(400).json({
      success: false,
      message:
        err.code === "LIMIT_FILE_SIZE"
          ? "Ảnh vượt quá 2 MB. Vui lòng chọn ảnh nhỏ hơn."
          : err.message || "Không thể đọc ảnh tải lên.",
    });
  });
}

// ======================================================
// [03] LẤY ẢNH ĐẠI DIỆN CỦA CHÍNH MÌNH
//
// GET /api/profile/avatar
// Không truy vấn avatar của người dùng khác.
// ======================================================

router.get("/avatar", async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT avatar_data, avatar_mime
       FROM users
       WHERE user_id = ?
       LIMIT 1`,
      [req.user.userId]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy tài khoản.",
      });
    }

    const row = rows[0];

    // Chuyển ảnh WebP thành data URL để React hiển thị.
    const avatar = row.avatar_data
      ? `data:${row.avatar_mime};base64,${Buffer.from(
          row.avatar_data
        ).toString("base64")}`
      : null;

    return res.json({
      success: true,
      data: {
        avatar_data_url: avatar,
      },
    });
  } catch (error) {
    console.error("[PROFILE GET AVATAR]", error.message);

    return res.status(500).json({
      success: false,
      message: "Không thể tải ảnh đại diện.",
    });
  }
});

// ======================================================
// [04] THAY ẢNH ĐẠI DIỆN
//
// PUT /api/profile/avatar
//
// form-data:
// avatar = File
//
// Sharp:
// - Kiểm tra ảnh thực sự đọc được.
// - Không nhận ảnh động.
// - Tự xoay theo EXIF.
// - Cắt vuông 256x256.
// - Chuyển thành WebP để tiết kiệm dung lượng.
// ======================================================

router.put("/avatar", uploadAvatar, async (req, res) => {
  if (!req.file) {
    return res.status(400).json({
      success: false,
      message: "Vui lòng chọn ảnh đại diện.",
    });
  }

  try {
    const metadata = await sharp(req.file.buffer, {
      limitInputPixels: 16_000_000,
    }).metadata();

    if (
      !["jpeg", "png", "webp"].includes(metadata.format) ||
      (metadata.pages || 1) > 1
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Ảnh không hợp lệ hoặc ảnh động chưa được hỗ trợ.",
      });
    }

    const avatarBuffer = await sharp(req.file.buffer, {
      limitInputPixels: 16_000_000,
    })
      .rotate()
      .resize(256, 256, {
        fit: "cover",
        position: "attention",
      })
      .webp({ quality: 82 })
      .toBuffer();

    // Chỉ cập nhật ảnh của người dùng hiện tại.
    await pool.query(
      `UPDATE users
       SET avatar_data = ?,
           avatar_mime = 'image/webp'
       WHERE user_id = ?`,
      [avatarBuffer, req.user.userId]
    );

    return res.json({
      success: true,
      message: "Đã cập nhật ảnh đại diện.",
      data: {
        avatar_data_url:
          `data:image/webp;base64,${avatarBuffer.toString("base64")}`,
      },
    });
  } catch (error) {
    console.error("[PROFILE UPLOAD AVATAR]", error.message);

    return res.status(400).json({
      success: false,
      message:
        "Không thể xử lý ảnh. Hãy thử ảnh JPG/PNG/WebP khác.",
    });
  }
});

// ======================================================
// [05] XÓA ẢNH ĐẠI DIỆN
//
// DELETE /api/profile/avatar
// Sau khi xóa, frontend dùng chữ cái đầu của họ tên.
// ======================================================

router.delete("/avatar", async (req, res) => {
  try {
    await pool.query(
      `UPDATE users
       SET avatar_data = NULL,
           avatar_mime = NULL
       WHERE user_id = ?`,
      [req.user.userId]
    );

    return res.json({
      success: true,
      message: "Đã xóa ảnh đại diện.",
      data: {
        avatar_data_url: null,
      },
    });
  } catch (error) {
    console.error("[PROFILE DELETE AVATAR]", error.message);

    return res.status(500).json({
      success: false,
      message: "Không thể xóa ảnh đại diện.",
    });
  }
});

// ======================================================
// [06] CHỐNG THỬ MẬT KHẨU LIÊN TỤC
// ======================================================

const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    success: false,
    message:
      "Thử quá nhiều lần. Vui lòng thử lại sau 15 phút.",
  },
});

function validNewPassword(password) {
  return (
    typeof password === "string" &&
    password.length >= 8 &&
    Buffer.byteLength(password, "utf8") <= 72
  );
}

// ======================================================
// [07] GỬI EMAIL THÔNG BÁO ĐỔI MẬT KHẨU
//
// Dùng SMTP sẵn có từ đăng ký/quên mật khẩu.
// Không gửi mật khẩu mới qua email.
// ======================================================

async function notifyPasswordChange(email) {
  if (
    !process.env.SMTP_HOST ||
    !process.env.SMTP_USER ||
    !process.env.SMTP_PASS
  ) {
    console.warn("[PROFILE PASSWORD] SMTP chưa cấu hình.");
    return false;
  }

  const port = Number(process.env.SMTP_PORT || 465);

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  const when = new Date().toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour12: false,
  });

  try {
    await transporter.sendMail({
      from: {
        name: "Kdocument Security",
        address: process.env.SMTP_USER,
      },

      to: email,

      subject:
        "Kdocument | Mật khẩu tài khoản đã được thay đổi",

      text: [
        "KDOCUMENT LMS - THÔNG BÁO BẢO MẬT",
        "",
        `Mật khẩu đã thay đổi lúc ${when} (giờ Việt Nam).`,
        "Các phiên đăng nhập cũ đã hết hiệu lực.",
        "Nếu không phải bạn, hãy liên hệ quản trị viên ngay.",
        "Kdocument không gửi mật khẩu qua email.",
      ].join("\n"),

      html: `
        <div style="
          font-family:Arial,sans-serif;
          max-width:540px;
          margin:auto;
          border:1px solid #e9e2f4;
          border-radius:12px;
          overflow:hidden;
        ">
          <div style="
            background:#7957bd;
            color:#fff;
            padding:22px;
          ">
            <strong style="font-size:21px">
              Kdocument LMS
            </strong>
            <div>Thông báo bảo mật</div>
          </div>

          <div style="
            padding:25px;
            color:#332b42;
            line-height:1.7;
          ">
            <h2>Mật khẩu đã thay đổi</h2>

            <p>
              Mật khẩu tài khoản Kdocument
              đã được cập nhật thành công.
            </p>

            <p>
              <b>Thời điểm:</b>
              ${when} (giờ Việt Nam)
            </p>

            <p>
              Các phiên đăng nhập cũ
              đã hết hiệu lực.
            </p>

            <div style="
              background:#fff3e8;
              padding:14px;
              border-radius:8px;
            ">
              Nếu không phải bạn,
              hãy liên hệ quản trị viên
              Kdocument ngay.
            </div>

            <p style="
              font-size:12px;
              color:#777;
            ">
              Email tự động, không chứa mật khẩu hoặc OTP.
            </p>
          </div>
        </div>
      `,
    });

    return true;
  } catch (error) {
    console.error("[PROFILE PASSWORD MAIL]", error.message);
    return false;
  }
}

// ======================================================
// [08] ĐỔI MẬT KHẨU KHI ĐÃ ĐĂNG NHẬP
//
// PATCH /api/profile/password
//
// 1. Kiểm tra mật khẩu hiện tại.
// 2. Không cho dùng lại mật khẩu cũ.
// 3. Băm mật khẩu mới.
// 4. Tăng auth_version, thu hồi JWT cũ.
// 5. Commit MySQL.
// 6. Gửi email cảnh báo bảo mật.
// ======================================================

router.patch(
  "/password",
  passwordLimiter,
  async (req, res) => {
    const currentPassword = req.body?.current_password;
    const newPassword = req.body?.new_password;

    if (
      typeof currentPassword !== "string" ||
      !currentPassword ||
      !validNewPassword(newPassword)
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Mật khẩu hiện tại không được để trống. " +
          "Mật khẩu mới cần ít nhất 8 ký tự, tối đa 72 byte UTF-8.",
      });
    }

    let conn;
    let email;

    try {
      conn = await pool.getConnection();
      await conn.beginTransaction();

      // [08.1] Khóa tài khoản trong transaction.
      const [rows] = await conn.query(
        `SELECT
           email,
           password_hash,
           status,
           is_active
         FROM users
         WHERE user_id = ?
         FOR UPDATE`,
        [req.user.userId]
      );

      if (
        !rows.length ||
        rows[0].status !== "ACTIVE" ||
        Number(rows[0].is_active) !== 1
      ) {
        await conn.rollback();

        return res.status(403).json({
          success: false,
          message: "Tài khoản không còn hoạt động.",
        });
      }

      const user = rows[0];

      // [08.2] Xác minh mật khẩu cũ.
      const matches = await bcrypt.compare(
        currentPassword,
        user.password_hash
      );

      if (!matches) {
        await conn.rollback();

        return res.status(401).json({
          success: false,
          message: "Mật khẩu hiện tại không chính xác.",
        });
      }

      // [08.3] Không cho đặt lại cùng mật khẩu.
      if (
        await bcrypt.compare(
          newPassword,
          user.password_hash
        )
      ) {
        await conn.rollback();

        return res.status(400).json({
          success: false,
          message:
            "Mật khẩu mới phải khác mật khẩu hiện tại.",
        });
      }

      // [08.4] Băm và cập nhật.
      const passwordHash = await bcrypt.hash(
        newPassword,
        12
      );

      await conn.query(
        `UPDATE users
         SET
           password_hash = ?,
           auth_version = auth_version + 1
         WHERE user_id = ?`,
        [passwordHash, req.user.userId]
      );

      email = user.email;

      // [08.5] Commit trước khi gửi email.
      await conn.commit();
    } catch (error) {
      if (conn) {
        await conn.rollback().catch(() => {});
      }

      console.error(
        "[PROFILE CHANGE PASSWORD]",
        error.message
      );

      return res.status(500).json({
        success: false,
        message: "Không thể cập nhật mật khẩu.",
      });
    } finally {
      if (conn) conn.release();
    }

    // Email lỗi không làm rollback mật khẩu đã đổi.
    const notificationSent =
      await notifyPasswordChange(email);

    return res.json({
      success: true,
      message:
        "Đổi mật khẩu thành công. Vui lòng đăng nhập lại.",
      data: {
        notification_sent: notificationSent,
      },
    });
  }
);

// ======================================================
// KDOCUMENT | DAY25 - ĐỔI TÊN HIỂN THỊ
//
// PATCH /api/profile/name
//
// body:
// {
//   "full_name": "Nguyễn Văn A"
// }
//
// CHỈ CẬP NHẬT users.full_name.
// KHÔNG cho sửa email, role hay password tại đây.
// ======================================================

router.patch("/name", async (req, res) => {
  // [01] Chỉ chấp nhận đúng thuộc tính full_name.
  // Request có email hoặc role sẽ bị từ chối.
  if (
    !req.body ||
    typeof req.body !== "object" ||
    Array.isArray(req.body) ||
    Object.keys(req.body).some(
      (key) => key !== "full_name"
    )
  ) {
    return res.status(400).json({
      success: false,
      message:
        "Chỉ được chỉnh sửa tên hiển thị. " +
        "Email đăng nhập không thể thay đổi.",
    });
  }

  // [02] Chuẩn hóa tên.
  const fullName =
    typeof req.body.full_name === "string"
      ? req.body.full_name
          .trim()
          .replace(/\s+/g, " ")
      : "";

  const length = Array.from(fullName).length;

  if (
    length < 2 ||
    length > 100 ||
    /[\u0000-\u001f\u007f]/.test(fullName)
  ) {
    return res.status(400).json({
      success: false,
      message:
        "Tên hiển thị cần từ 2 đến 100 ký tự hợp lệ.",
    });
  }

  try {
    // [03] Danh tính lấy từ JWT đã xác thực.
    const [rows] = await pool.query(
      `SELECT user_id, email, role
       FROM users
       WHERE user_id = ?
       LIMIT 1`,
      [req.user.userId]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Tài khoản không tồn tại.",
      });
    }

    // [04] Chỉ cập nhật duy nhất cột full_name.
    await pool.query(
      `UPDATE users
       SET full_name = ?
       WHERE user_id = ?`,
      [
        fullName,
        req.user.userId,
      ]
    );

    // [05] Trả lại thông tin mới cho frontend.
    return res.json({
      success: true,
      message: "Đã cập nhật tên hiển thị.",
      data: {
        user_id: rows[0].user_id,
        full_name: fullName,
        email: rows[0].email,
        role: rows[0].role,
      },
    });
  } catch (error) {
    console.error(
      "[PROFILE UPDATE NAME]",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Không thể cập nhật tên hiển thị.",
    });
  }
});

module.exports = router;
