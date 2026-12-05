"use strict";

const express = require("express");
const multer = require("multer");
const boundedUploadStorage = require("../config/boundedUploadStorage");
const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
const router = express.Router({ mergeParams: true });
const {
  listAssignments, getAssignment, createAssignment, updateAssignment,
  updateAssignmentStatus, deleteAssignment, downloadAttachment, authorizeUpload,
} = require("../controllers/classAssignments.controller");

const { authorizeSubmissionUpload, submitAssignment, listSubmissions, gradeSubmission,
  downloadMySubmission, downloadStudentSubmission } = require("../controllers/classSubmissions.controller");

const receive = multer({ storage: multer.memoryStorage(), limits: {
  fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 2, fieldSize: 64 * 1024, parts: 4,
} }).single("attachment");

// Keep the existing JSON API compatible; multipart is only needed with a file.
function parseAttachment(req, res, next) {
  if (!req.is("multipart/form-data")) return next();
  receive(req, res, (error) => {
    if (error) return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({
      success: false, message: error.code === "LIMIT_FILE_SIZE" ? "Tệp vượt quá 200 MB." : "Dữ liệu tải lên không hợp lệ.",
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

// Submissions accept repeated attachment fields; assignment question upload is unchanged.
const receiveSubmission = multer({ storage: boundedUploadStorage(MAX_UPLOAD_BYTES), limits: {
  fileSize: MAX_UPLOAD_BYTES, files: 5, fields: 2, fieldSize: 64 * 1024, parts: 8,
} }).array("attachment", 5);
function parseSubmission(req, res, next) {
  if (!req.is("multipart/form-data")) return next();
  receiveSubmission(req, res, error => {
    if (error) return res.status(["LIMIT_FILE_SIZE", "LIMIT_TOTAL_SIZE"].includes(error.code) ? 413 : 400).json({ success: false,
      message: error.code === "LIMIT_TOTAL_SIZE" ? "Tổng dung lượng tệp tối đa 200 MB." : error.code === "LIMIT_FILE_SIZE" ? "Mỗi tệp tối đa 200 MB." : "Dữ liệu tải lên không hợp lệ hoặc quá 5 tệp." });
    try {
      if (!req.files?.length || typeof req.body.payload !== "string" || Object.keys(req.body).some(key => !["payload", "attachment_name", "attachment_names"].includes(key))) throw new Error("invalid upload");
      if (req.body.attachment_names !== undefined) {
        const names = JSON.parse(req.body.attachment_names);
        if (req.body.attachment_name !== undefined || !Array.isArray(names) || names.length !== req.files.length || names.some(name => typeof name !== "string" || !name)) throw new Error("invalid names");
        req.attachmentNames = names;
      } else if (req.body.attachment_name !== undefined) {
        if (req.files.length !== 1 || typeof req.body.attachment_name !== "string") throw new Error("invalid name");
        req.attachmentName = req.body.attachment_name;
      }
      req.body = JSON.parse(req.body.payload);
    } catch (_) { return res.status(400).json({ success: false, message: "Nội dung bài nộp hoặc tệp không hợp lệ." }); }
    return next();
  });
}

// Mounted after verifyToken in class.routes.js.
router.get("/", listAssignments);
router.post("/", authorizeUpload, parseAttachment, createAssignment);
router.get("/:assignmentId/attachment", downloadAttachment);
router.get("/:assignmentId/submission/attachment", downloadMySubmission);
router.get("/:assignmentId/submission/attachment/:fileId", downloadMySubmission);
router.put("/:assignmentId/submission", authorizeSubmissionUpload, parseSubmission, submitAssignment);
router.get("/:assignmentId/submissions", listSubmissions);
router.get("/:assignmentId/submissions/:studentId/attachment", downloadStudentSubmission);
router.get("/:assignmentId/submissions/:studentId/attachment/:fileId", downloadStudentSubmission);
router.patch("/:assignmentId/submissions/:studentId/grade", gradeSubmission);
router.get("/:assignmentId", getAssignment);
router.patch("/:assignmentId/status", updateAssignmentStatus);
router.patch("/:assignmentId", authorizeUpload, parseAttachment, updateAssignment);
router.delete("/:assignmentId", deleteAssignment);
module.exports = router;
