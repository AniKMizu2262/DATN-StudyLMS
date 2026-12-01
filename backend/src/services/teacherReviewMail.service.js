
"use strict";

// ======================================================
// KDOCUMENT | DAY25 - EMAIL XÉT DUYỆT GIẢNG VIÊN
//
// APPROVED: Gửi thông báo cấp quyền TEACHER.
// REJECTED: Gửi thông báo từ chối kèm lý do.
//
// Email gửi tới users.email, không dùng work_email.
// Lỗi SMTP không làm mất kết quả đã lưu vào MySQL.
// ======================================================

const nodemailer = require("nodemailer");

// [01] Chống chèn HTML qua tên và ghi chú của người dùng.
function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (char) => {
      const entities = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      };

      return entities[char];
    }
  );
}

// [02] Hàm gửi mail dùng sau khi ADMIN xét duyệt.
async function sendTeacherReviewMail({
  to,
  fullName,
  requestId,
  decision,
  reviewNote,
}) {
  if (!["APPROVED", "REJECTED"].includes(decision)) {
    return false;
  }

  const {
    SMTP_HOST,
    SMTP_USER,
    SMTP_PASS,
  } = process.env;

  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !to) {
    console.warn(
      "[TEACHER MAIL] Thiếu SMTP hoặc email người nhận."
    );
    return false;
  }

  const approved = decision === "APPROVED";

  const title = approved
    ? "Yêu cầu giảng viên đã được phê duyệt"
    : "Yêu cầu giảng viên chưa được chấp thuận";

  const description = approved
    ? "Tài khoản Kdocument của bạn đã được cấp " +
      "vai trò GIẢNG VIÊN. Vui lòng đăng nhập lại " +
      "để nhận quyền mới. Bạn chỉ được quản lý " +
      "những môn học đã được phân công phụ trách."
    : "Quản trị viên chưa chấp thuận yêu cầu " +
      "giảng viên của bạn. Bạn có thể kiểm tra " +
      "lý do và gửi lại hồ sơ trong Cài đặt tài khoản.";

  const note =
    typeof reviewNote === "string" &&
    reviewNote.trim()
      ? reviewNote.trim()
      : "Không có ghi chú bổ sung.";

  const timestamp = new Date().toLocaleString(
    "vi-VN",
    {
      timeZone: "Asia/Ho_Chi_Minh",
      hour12: false,
    }
  );

  // [03] Nội dung text cho ứng dụng email không hỗ trợ HTML.
  const text = [
    "KDOCUMENT LMS",
    "THÔNG BÁO XÉT DUYỆT GIẢNG VIÊN",
    "",
    `Xin chào ${fullName},`,
    "",
    title,
    description,
    "",
    `Mã hồ sơ: #${requestId}`,
    `Thời gian: ${timestamp}`,
    `Ghi chú ADMIN: ${note}`,
    "",
    "Đây là email tự động từ Kdocument.",
  ].join("\n");

  // [04] Nội dung HTML, đồng bộ màu tím Kdocument.
  const html = `
    <div style="
      max-width:560px;
      margin:auto;
      border:1px solid #e8e1f2;
      border-radius:14px;
      overflow:hidden;
      font-family:Arial,sans-serif;
      color:#332b42;
    ">
      <div style="
        padding:24px;
        background:#7957bd;
        color:white;
      ">
        <strong style="font-size:22px">
          Kdocument LMS
        </strong>
        <div style="font-size:12px;margin-top:6px">
          Thông báo xét duyệt giảng viên
        </div>
      </div>

      <div style="
        padding:25px;
        line-height:1.7;
        font-size:14px;
      ">
        <p>
          Xin chào
          <strong>${escapeHtml(fullName)}</strong>,
        </p>

        <h2 style="
          font-size:20px;
          color:${approved ? "#28734c" : "#a33a3a"};
        ">
          ${escapeHtml(title)}
        </h2>

        <p>${escapeHtml(description)}</p>

        <div style="
          padding:16px;
          background:#f7f3fc;
          border-radius:10px;
        ">
          <p>
            <strong>Mã hồ sơ:</strong>
            #${escapeHtml(requestId)}
          </p>

          <p>
            <strong>Thời gian:</strong>
            ${escapeHtml(timestamp)}
          </p>

          <p style="margin-bottom:4px">
            <strong>Ghi chú ADMIN:</strong>
          </p>

          <div style="
            white-space:pre-wrap;
            overflow-wrap:anywhere;
          ">${escapeHtml(note)}</div>
        </div>

        <p style="
          font-size:12px;
          color:#81778f;
        ">
          Đây là email tự động.
          Không chứa mật khẩu hoặc mã OTP.
        </p>
      </div>
    </div>
  `;

  // [05] Kết nối Gmail SMTP theo .env đang có từ Day24.
  const port = Number(process.env.SMTP_PORT || 465);

  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  try {
    await transporter.sendMail({
      from: {
        name: "Kdocument LMS",
        address: SMTP_USER,
      },
      to,
      subject: `Kdocument | ${title}`,
      text,
      html,
    });

    return true;
  } catch (error) {
    console.error(
      "[TEACHER REVIEW MAIL]",
      error.message
    );

    return false;
  } finally {
    transporter.close();
  }
}

module.exports = {
  sendTeacherReviewMail,
};
