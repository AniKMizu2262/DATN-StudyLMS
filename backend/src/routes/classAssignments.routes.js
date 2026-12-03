"use strict";

const express = require("express");
const multer = require("multer");
const router = express.Router({ mergeParams: true });
const {
  listAssignments, getAssignment, createAssignment, updateAssignment,
  updateAssignmentStatus, deleteAssignment, downloadAttachment, authorizeUpload,
} = require("../controllers/classAssignments.controller");

const receive = multer({ storage: multer.memoryStorage(), limits: {
  fileSize: 10 * 1024 * 1024, files: 1, fields: 2, fieldSize: 64 * 1024, parts: 4,
} }).single("attachment");

// Keep the existing JSON API compatible; multipart is only needed with a file.
function parseAttachment(req, res, next) {
  if (!req.is("multipart/form-data")) return next();
  receive(req, res, (error) => {
    if (error) return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({
      success: false, message: error.code === "LIMIT_FILE_SIZE" ? "Tệp vượt quá 10 MB." : "Dữ liệu tải lên không hợp lệ.",
    });
    try {
      if (!req.file || typeof req.body.payload !== "string" ||
          Object.keys(req.body).some(key => !["payload", "attachment_name"].includes(key)) ||
          (req.body.attachment_name !== undefined && typeof req.body.attachment_name !== "string")) throw new Error("invalid upload");
      req.attachmentName = req.body.attachment_name;
      req.body = JSON.parse(req.body.payload);
    } catch (_) {
      return res.status(400).json({ success: false, message: "Nội dung bài tập hoặc tệp không hợp lệ." });
    }
    return next();
  });
}

// Mounted after verifyToken in class.routes.js.
router.get("/", listAssignments);
router.post("/", authorizeUpload, parseAttachment, createAssignment);
router.get("/:assignmentId/attachment", downloadAttachment);
router.get("/:assignmentId", getAssignment);
router.patch("/:assignmentId/status", updateAssignmentStatus);
router.patch("/:assignmentId", authorizeUpload, parseAttachment, updateAssignment);
router.delete("/:assignmentId", deleteAssignment);
module.exports = router;
