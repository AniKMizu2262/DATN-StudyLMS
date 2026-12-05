"use strict";

const { internals } = require("./classAssignments.controller");
const { pool, own, isObject, fail, idOf, errorResponse, checkAccess,
  checkReadAccess, loadAssignment, getOwnSubmission, submissionColumns, attachSubmissionFiles,
  transaction, validateAttachment } = internals;

function ids(req) {
  return [idOf(req.params.id, "ID lớp"), idOf(req.params.assignmentId, "ID bài tập")];
}
function studentOnly(req) {
  if (req.user?.role !== "STUDENT") fail(403, "Chỉ sinh viên được nộp bài.");
}
function checkVisible(item) {
  if (item.status === "DRAFT") fail(404, "Không tìm thấy bài tập trong lớp này.");
}
function checkOpen(item) {
  checkVisible(item);
  if (item.status !== "PUBLISHED") fail(409, "Bài tập đã đóng.");
  if (item.due_at && Date.parse(item.due_at) <= Date.now()) fail(409, "Đã hết hạn nộp bài.");
}
const MAX_FILES = 5;
const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
function answerFields(body) {
  if (!isObject(body) || Object.keys(body).some(key => !["answer_text", "keep_attachment", "keep_file_ids"].includes(key))) fail(400, "Dữ liệu bài nộp không hợp lệ.");
  const text = own(body, "answer_text") ? body.answer_text : "";
  if (typeof text !== "string" || text.length > 10000) fail(400, "Bài làm tối đa 10.000 ký tự.");
  if (own(body, "keep_attachment") && typeof body.keep_attachment !== "boolean") fail(400, "Yêu cầu giữ tệp không hợp lệ.");
  const keepIds = own(body, "keep_file_ids") ? body.keep_file_ids : null;
  if (own(body, "keep_file_ids") && (!Array.isArray(keepIds) || keepIds.length > MAX_FILES ||
      keepIds.some(id => !Number.isInteger(id) || id < 1 || id > MAX_FILES) || new Set(keepIds).size !== keepIds.length || own(body, "keep_attachment"))) {
    fail(400, "Danh sách tệp giữ lại không hợp lệ.");
  }
  return { text: text.trim() || null, keep: body.keep_attachment === true, keepIds };
}
function uploadedFiles(req) {
  const files = req.files || (req.file ? [req.file] : []);
  if (files.length > MAX_FILES) fail(400, "Tối đa 5 tệp bài làm.");
  return files.map((file, i) => validateAttachment({ file, attachmentName: req.attachmentNames?.[i] ?? req.attachmentName }));
}
function checkTotal(files) {
  if (files.length > MAX_FILES) fail(400, "Tối đa 5 tệp bài làm.");
  if (files.reduce((total, file) => total + file.size, 0) > MAX_TOTAL_BYTES) fail(413, "Tổng dung lượng tệp không quá 200 MB.");
}

// Reject unauthorized uploads before allocating memory. Recheck under locks
// in the mutation handler, including the deadline and grade state.
async function authorizeSubmissionUpload(req, res, next) {
  try {
    studentOnly(req);
    const [classId, assignmentId] = ids(req);
    const classroom = await checkReadAccess(pool, classId, req.user);
    if (classroom.status !== "ACTIVE") fail(409, "Lớp đã lưu trữ, không nhận bài nộp.");
    checkOpen(await loadAssignment(pool, classId, assignmentId));
    const previous = await getOwnSubmission(pool, assignmentId, req.user.userId);
    if (previous && previous.score !== null) fail(409, "Bài đã chấm, không thể nộp lại.");
    return next();
  } catch (error) { return errorResponse(res, error, "SUBMIT ACCESS"); }
}

async function submitAssignment(req, res) {
  try {
    studentOnly(req);
    const [classId, assignmentId] = ids(req);
    const { text, keep, keepIds } = answerFields(req.body);
    const incoming = uploadedFiles(req);
    checkTotal(incoming);
    if (incoming.length && keep) fail(400, "Không thể vừa giữ vừa thay thế tệp cũ bằng API cũ.");
    const result = await transaction(async db => {
      await checkReadAccess(db, classId, req.user, true);
      checkOpen(await loadAssignment(db, classId, assignmentId, true));
      const [rows] = await db.query(`SELECT score, original_name FROM class_assignment_submissions
        WHERE assignment_id = ? AND student_id = ? FOR UPDATE`, [assignmentId, req.user.userId]);
      const previous = rows[0];
      if (previous && previous.score !== null) fail(409, "Bài đã chấm, không thể nộp lại.");
      const userId = req.user.userId;
      let retained = [];
      if (keep || keepIds?.length) {
        if (!previous) fail(400, "Không có tệp cũ để giữ lại.");
        const [old] = await db.query(`SELECT 1 AS file_id, original_name, file_size, file_data FROM class_assignment_submissions
          WHERE assignment_id = ? AND student_id = ? AND file_data IS NOT NULL
          UNION ALL SELECT file_id, original_name, file_size, file_data FROM class_assignment_submission_files
          WHERE assignment_id = ? AND student_id = ? ORDER BY file_id`, [assignmentId, userId, assignmentId, userId]);
        if ((keep && !old.length) || (keepIds && keepIds.some(id => !old.some(file => file.file_id === id)))) fail(400, "Tệp cũ không tồn tại. Hãy tải lại dữ liệu.");
        retained = old.filter(file => keep || keepIds.includes(file.file_id)).map(file => ({ name: file.original_name, size: file.file_size, bytes: file.file_data }));
      }
      const files = [...retained, ...incoming];
      checkTotal(files);
      if (!text && !files.length) fail(400, "Hãy nhập nội dung hoặc đính kèm tệp bài làm.");
      const first = files[0];
      if (previous) {
        await db.execute(`UPDATE class_assignment_submissions SET answer_text = ?, original_name = ?, file_size = ?, file_data = ?, submitted_at = UTC_TIMESTAMP()
          WHERE assignment_id = ? AND student_id = ?`, [text, first?.name ?? null, first?.size ?? null, first?.bytes ?? null, assignmentId, userId]);
        await db.execute(`DELETE FROM class_assignment_submission_files WHERE assignment_id = ? AND student_id = ?`, [assignmentId, userId]);
      } else {
        await db.execute(`INSERT INTO class_assignment_submissions (assignment_id, student_id, answer_text, original_name, file_size, file_data, submitted_at)
          VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`, [assignmentId, userId, text, first?.name ?? null, first?.size ?? null, first?.bytes ?? null]);
      }
      for (let i = 1; i < files.length; i++) {
        const file = files[i];
        await db.execute(`INSERT INTO class_assignment_submission_files (assignment_id, student_id, file_id, original_name, file_size, file_data)
          VALUES (?, ?, ?, ?, ?, ?)`, [assignmentId, userId, i + 1, file.name, file.size, file.bytes]);
      }
      return { created: !previous, item: await getOwnSubmission(db, assignmentId, req.user.userId) };
    });
    return res.status(result.created ? 201 : 200).json({ success: true, message: result.created ? "Đã nộp bài." : "Đã nộp lại bài.", data: result.item });
  } catch (error) { return errorResponse(res, error, "SUBMIT"); }
}

async function listSubmissions(req, res) {
  try {
    const [classId, assignmentId] = ids(req);
    await checkAccess(pool, classId, req.user);
    const assignment = await loadAssignment(pool, classId, assignmentId);
    checkVisible(assignment);
    // Includes enrolled students who have not yet submitted; never select BLOBs.
    const [rows] = await pool.query(`SELECT ce.student_id AS member_id, u.full_name, u.email, ${submissionColumns}
      FROM class_enrollments ce JOIN users u ON u.user_id = ce.student_id
      LEFT JOIN class_assignment_submissions s ON s.student_id = ce.student_id AND s.assignment_id = ?
      WHERE ce.class_id = ? ORDER BY u.full_name, ce.student_id`, [assignmentId, classId]);
    await attachSubmissionFiles(pool, rows);
    const data = rows.map(row => ({ student_id: row.member_id, full_name: row.full_name, email: row.email,
      submission: row.assignment_id === null ? null : {
        assignment_id: row.assignment_id, student_id: row.student_id, answer_text: row.answer_text,
        original_name: row.original_name, file_size: row.file_size, attachments: row.attachments, submitted_at: row.submitted_at,
        score: row.score, feedback: row.feedback, graded_by: row.graded_by, graded_at: row.graded_at,
      } }));
    return res.json({ success: true, data });
  } catch (error) { return errorResponse(res, error, "SUBMISSIONS LIST"); }
}

async function gradeSubmission(req, res) {
  try {
    const [classId, assignmentId] = ids(req);
    const studentId = idOf(req.params.studentId, "ID sinh viên");
    const body = req.body;
    if (!isObject(body) || Object.keys(body).some(key => !["score", "feedback"].includes(key)) ||
      !["number", "string"].includes(typeof body.score) || !/^\d+(?:\.\d{1,2})?$/.test(String(body.score)) || Number(body.score) > 999.99 ||
      (own(body, "feedback") && (typeof body.feedback !== "string" || body.feedback.length > 10000))) fail(400, "Điểm hoặc nhận xét không hợp lệ.");
    const score = Number(body.score);
    const feedback = own(body, "feedback") ? body.feedback.trim() || null : null;
    const item = await transaction(async db => {
      await checkAccess(db, classId, req.user, true);
      const assignment = await loadAssignment(db, classId, assignmentId, true);
      checkVisible(assignment);
      if (score > Number(assignment.max_score)) fail(400, "Điểm không được vượt quá điểm tối đa của bài tập.");
      const [rows] = await db.query(`SELECT 1 FROM class_assignment_submissions WHERE assignment_id = ? AND student_id = ? FOR UPDATE`, [assignmentId, studentId]);
      if (!rows.length) fail(404, "Sinh viên chưa nộp bài.");
      await db.query(`UPDATE class_assignment_submissions SET score = ?, feedback = ?, graded_by = ?, graded_at = UTC_TIMESTAMP()
        WHERE assignment_id = ? AND student_id = ?`, [score.toFixed(2), feedback, req.user.userId, assignmentId, studentId]);
      return getOwnSubmission(db, assignmentId, studentId);
    });
    return res.json({ success: true, message: "Đã lưu điểm và nhận xét.", data: item });
  } catch (error) { return errorResponse(res, error, "GRADE"); }
}

async function sendFile(req, res, ownFile) {
  try {
    const [classId, assignmentId] = ids(req);
    if (ownFile) { studentOnly(req); await checkReadAccess(pool, classId, req.user); }
    else await checkAccess(pool, classId, req.user);
    const studentId = ownFile ? req.user.userId : idOf(req.params.studentId, "ID sinh viên");
    const fileId = req.params.fileId === undefined ? 1 : idOf(req.params.fileId, "ID tệp");
    if (fileId > MAX_FILES) fail(404, "Không tìm thấy tệp bài làm.");
    const table = fileId === 1 ? "class_assignment_submissions" : "class_assignment_submission_files";
    const [rows] = await pool.query(`SELECT s.original_name, s.file_data FROM ${table} s
      JOIN class_assignments a ON a.assignment_id = s.assignment_id
      WHERE a.class_id = ? AND a.assignment_id = ? AND a.status IN ('PUBLISHED','CLOSED') AND s.student_id = ? AND s.file_data IS NOT NULL${fileId === 1 ? "" : " AND s.file_id = ?"}`, [classId, assignmentId, studentId, ...(fileId === 1 ? [] : [fileId])]);
    if (!rows.length) fail(404, "Không tìm thấy tệp bài làm.");
    res.attachment(rows[0].original_name);
    res.set("Content-Type", "application/octet-stream");
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Cache-Control", "private, no-store");
    return res.send(rows[0].file_data);
  } catch (error) { return errorResponse(res, error, "SUBMISSION DOWNLOAD"); }
}
const downloadMySubmission = (req, res) => sendFile(req, res, true);
const downloadStudentSubmission = (req, res) => sendFile(req, res, false);

module.exports = { authorizeSubmissionUpload, submitAssignment, listSubmissions, gradeSubmission, downloadMySubmission, downloadStudentSubmission };
