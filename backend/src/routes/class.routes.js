
"use strict";

const express = require("express");

const verifyToken = require(
  "../middleware/auth.middleware"
);

const {
  getMyClasses,
  createClass,
  getClassById,
  joinClass,
  getInvite,
  rotateInvite,
  setInviteEnabled,
  updateClassStatus,
  getStudents,
} = require("../controllers/class.controller");

const {
  listClassMaterials,
  listAvailableMaterials,
  addClassMaterial,
  removeClassMaterial,
} = require("../controllers/classMaterials.controller");

const router = express.Router();

// ======================================================
// XÁC THỰC
// ======================================================

router.use(verifyToken);

router.use(verifyToken);
router.use("/:id/assignments", require("./classAssignments.routes"));
router.use("/:id/posts", require("./classPosts.routes"));
// ======================================================
// GIỚI HẠN THỬ MÃ MỜI
// ======================================================

const attempts = new Map();

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;

function limitJoinAttempts(req, res, next) {
  const key = req.user.userId;
  const now = Date.now();

  let record = attempts.get(key);

  if (
    !record ||
    now - record.startedAt >= WINDOW_MS
  ) {
    record = {
      startedAt: now,
      count: 0,
    };
  }

  if (record.count >= MAX_ATTEMPTS) {
    return res.status(429).json({
      success: false,
      message:
        "Bạn đã nhập mã quá nhiều lần. Vui lòng thử lại sau 15 phút.",
    });
  }

  record.count += 1;
  attempts.set(key, record);

  if (attempts.size > 5000) {
    for (const [userId, value] of attempts) {
      if (
        now - value.startedAt >= WINDOW_MS
      ) {
        attempts.delete(userId);
      }
    }
  }

  return next();
}

// ======================================================
// API LỚP HỌC ĐÃ CÓ
// ======================================================

// Danh sách lớp theo tài khoản.
router.get(
  "/mine",
  getMyClasses
);

// Sinh viên tham gia bằng mã.
router.post(
  "/join",
  limitJoinAttempts,
  joinClass
);

// ADMIN / TEACHER tạo lớp.
router.post(
  "/",
  createClass
);

// ======================================================
// API HỌC LIỆU THEO LỚP
// ======================================================

// Danh sách tài liệu có thể đưa vào lớp.
router.get(
  "/:id/materials/available",
  listAvailableMaterials
);

// Danh sách học liệu đã được gắn vào lớp.
router.get(
  "/:id/materials",
  listClassMaterials
);

// Giảng viên / ADMIN thêm tài liệu vào lớp.
router.post(
  "/:id/materials",
  addClassMaterial
);

// Gỡ tài liệu khỏi lớp.
router.delete(
  "/:id/materials/:documentId",
  removeClassMaterial
);

// ======================================================
// API QUẢN LÝ LỚP CŨ
// ======================================================

// Danh sách sinh viên.
router.get(
  "/:id/students",
  getStudents
);

// Xem mã mời.
router.get(
  "/:id/invite",
  getInvite
);

// Tạo mã mời mới.
router.post(
  "/:id/invite/regenerate",
  rotateInvite
);

// Bật / khóa mã mời.
router.patch(
  "/:id/invite",
  setInviteEnabled
);

// Lưu trữ / kích hoạt lớp.
router.patch(
  "/:id/status",
  updateClassStatus
);

// Xem chi tiết lớp.
router.get(
  "/:id",
  getClassById
);

module.exports = router;
