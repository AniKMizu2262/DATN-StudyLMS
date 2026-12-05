"use strict";

const pool = require("../config/database");

const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function fail(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  throw error;
}

function idOf(value, label) {
  const raw = typeof value === "number" ? String(value) : value;
  if (typeof raw !== "string" || !/^[1-9]\d*$/.test(raw)) fail(400, `${label} không hợp lệ.`);
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id > 4294967295) fail(400, `${label} không hợp lệ.`);
  return id;
}

function errorResponse(res, error, operation) {
  if (!error.statusCode) console.error(`[CLASS ASSIGNMENTS ${operation}]`, error);
  return res.status(error.statusCode || 500).json({
    success: false,
    message: error.statusCode ? error.message : "Không thể xử lý bài tập lớp học.",
  });
}

// Reuse the Day27 policy: teacher must manage both class and subject.
// Mutation callers lock the class row in a transaction before changing assignments.
async function checkAccess(db, classId, user, write = false) {
  if (!["ADMIN", "TEACHER"].includes(user?.role)) fail(403, "Bạn không có quyền quản lý bài tập.");
  const [classes] = await db.query(
    `SELECT class_id, subject_id, status FROM classes WHERE class_id = ?${write ? " FOR UPDATE" : ""}`,
    [classId]
  );
  if (!classes.length) fail(404, "Không tìm thấy lớp học.");
  const classroom = classes[0];
  if (user.role === "TEACHER") {
    const [assigned] = await db.query(
      `SELECT 1 FROM class_teachers ct
       INNER JOIN subject_teachers st ON st.teacher_id = ct.teacher_id
       WHERE ct.class_id = ? AND ct.teacher_id = ? AND st.subject_id = ?
       LIMIT 1${write ? " FOR UPDATE" : ""}`,
      [classId, user.userId, classroom.subject_id]
    );
    if (!assigned.length) fail(403, "Bạn không phụ trách lớp và môn học này.");
  }
  if (write && classroom.status !== "ACTIVE") fail(409, "Lớp đã lưu trữ, không thể chỉnh sửa bài tập.");
  return classroom;
}

// STUDENT may read enrolled classes, but cannot manage assignments.
// Mutation paths lock the class and enrollment in the same order as Day28.
async function checkReadAccess(db, classId, user, write = false) {
  if (user?.role !== "STUDENT") return checkAccess(db, classId, user, write);
  const [classes] = await db.query(
    `SELECT class_id, subject_id, status FROM classes WHERE class_id = ?${write ? " FOR UPDATE" : ""}`, [classId]);
  if (!classes.length) fail(404, "Không tìm thấy lớp học.");
  const [enrolled] = await db.query(`SELECT 1 FROM class_enrollments WHERE class_id = ? AND student_id = ?${write ? " FOR UPDATE" : ""}`, [classId, user.userId]);
  if (!enrolled.length) fail(403, "Bạn chưa tham gia lớp học này.");
  if (write && classes[0].status !== "ACTIVE") fail(409, "Lớp đã lưu trữ, không nhận bài nộp.");
  return classes[0];
}

const submissionColumns = `s.assignment_id, s.student_id, s.answer_text, s.original_name, s.file_size,
  DATE_FORMAT(s.submitted_at, '%Y-%m-%dT%H:%i:%sZ') AS submitted_at,
  s.score, s.feedback, s.graded_by,
  DATE_FORMAT(s.graded_at, '%Y-%m-%dT%H:%i:%sZ') AS graded_at`;

// File 1 stays in the original submission row; files 2–5 are stored separately.
// This preserves existing submissions, CHECK constraints and the original download API.
async function attachSubmissionFiles(db, rows) {
  const submitted = rows.filter(row => row.assignment_id !== null);
  for (const row of submitted) row.attachments = row.original_name ? [
    { file_id: 1, original_name: row.original_name, file_size: row.file_size }
  ] : [];
  // Read metadata only, in bounded batches; never include BLOBs in list responses.
  for (let i = 0; i < submitted.length; i += 200) {
    const batch = submitted.slice(i, i + 200);
    const lookup = new Map(batch.map(row => [`${row.assignment_id}:${row.student_id}`, row]));
    const [files] = await db.query(`SELECT assignment_id, student_id, file_id, original_name, file_size
      FROM class_assignment_submission_files WHERE (assignment_id, student_id) IN (${batch.map(() => '(?, ?)').join(', ')})
      ORDER BY file_id`, batch.flatMap(row => [row.assignment_id, row.student_id]));
    for (const file of files) {
      const row = lookup.get(`${file.assignment_id}:${file.student_id}`);
      if (row) row.attachments.push({ file_id: file.file_id, original_name: file.original_name, file_size: file.file_size });
    }
  }
  return rows;
}
async function getOwnSubmission(db, assignmentId, userId) {
  const [rows] = await db.query(`SELECT ${submissionColumns} FROM class_assignment_submissions s WHERE s.assignment_id = ? AND s.student_id = ?`, [assignmentId, userId]);
  await attachSubmissionFiles(db, rows);
  return rows[0] || null;
}

// due_at and published_at are UTC DATETIME values; return ISO strings to avoid
// the mysql driver's local-time interpretation of these fields.
const columns = `assignment_id, class_id, created_by, title, instructions,
  DATE_FORMAT(due_at, '%Y-%m-%dT%H:%i:%sZ') AS due_at,
  max_score, status,
  DATE_FORMAT(published_at, '%Y-%m-%dT%H:%i:%sZ') AS published_at,
  created_at, updated_at,
  (SELECT original_name FROM class_assignment_attachments f
   WHERE f.assignment_id = class_assignments.assignment_id) AS attachment_name,
  (SELECT file_size FROM class_assignment_attachments f
   WHERE f.assignment_id = class_assignments.assignment_id) AS attachment_size`;

async function loadAssignment(db, classId, assignmentId, lock = false) {
  const [rows] = await db.query(
    `SELECT ${columns} FROM class_assignments
     WHERE class_id = ? AND assignment_id = ?${lock ? " FOR UPDATE" : ""}`,
    [classId, assignmentId]
  );
  if (!rows.length) fail(404, "Không tìm thấy bài tập trong lớp này.");
  return rows[0];
}

function utcDate(value) {
  if (value === null) return null;
  // Require an explicit timezone and a valid calendar date; reject rollover dates.
  const match = typeof value === "string" && /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) fail(400, "Hạn nộp phải là ISO 8601 có múi giờ, hoặc null.");
  const [, y, m, d, h, min, sec, zone] = match;
  const calendar = new Date(Date.UTC(+y, +m - 1, +d, +h, +min, +sec));
  if (+y < 1000 || calendar.getUTCFullYear() !== +y || calendar.getUTCMonth() !== +m - 1 ||
      calendar.getUTCDate() !== +d || calendar.getUTCHours() !== +h ||
      calendar.getUTCMinutes() !== +min || calendar.getUTCSeconds() !== +sec ||
      (zone !== "Z" && (+zone.slice(1, 3) > 23 || +zone.slice(4, 6) > 59))) {
    fail(400, "Hạn nộp không hợp lệ.");
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() < 1000 || date.getUTCFullYear() > 9999) {
    fail(400, "Hạn nộp không hợp lệ.");
  }
  return date.toISOString().slice(0, 19).replace("T", " ");
}

function parseFields(body, create) {
  if (!isObject(body)) fail(400, "Nội dung yêu cầu không hợp lệ.");
  const allowed = ["title", "instructions", "due_at", "max_score", ...(create ? ["status"] : ["remove_attachment"])];
  if (Object.keys(body).some((key) => !allowed.includes(key))) fail(400, "Có trường không được phép chỉnh sửa.");
  const fields = {};
  if (create || own(body, "title")) {
    if (typeof body.title !== "string" || !body.title.trim() || body.title.trim().length > 255) fail(400, "Tên bài tập phải có từ 1 đến 255 ký tự.");
    fields.title = body.title.trim();
  }
  if (create || own(body, "instructions")) {
    const value = own(body, "instructions") ? body.instructions : "";
    if (typeof value !== "string" || value.length > 10000) fail(400, "Nội dung bài tập tối đa 10.000 ký tự.");
    fields.instructions = value.trim();
  }
  if (create || own(body, "due_at")) fields.due_at = utcDate(own(body, "due_at") ? body.due_at : null);
  if (create || own(body, "max_score")) {
    const value = own(body, "max_score") ? body.max_score : 10;
    if ((typeof value !== "number" && typeof value !== "string") || !/^\d+(?:\.\d{1,2})?$/.test(String(value)) || Number(value) <= 0 || Number(value) > 999.99) {
      fail(400, "Điểm tối đa phải từ 0,01 đến 999,99 (tối đa 2 chữ số thập phân).");
    }
    fields.max_score = Number(value).toFixed(2);
  }
  if (!create && own(body, "remove_attachment") && typeof body.remove_attachment !== "boolean") fail(400, "Yêu cầu gỡ tệp không hợp lệ.");
  return fields;
}

// A single optional attachment; stored transactionally with the assignment.
const MAX_FILE_BYTES = 200 * 1024 * 1024;
const ALLOWED_EXT = /\.(pdf|docx?|xlsx?|pptx?|txt|csv|zip|png|jpe?g)$/i;
function validateAttachment(req) {
  if (!req.file) return null;
  const name = req.attachmentName || req.file.originalname;
  if (typeof name !== "string" || name.length > 255 || !name.trim() ||
      /[\\/\x00-\x1f\x7f]/.test(name) || !ALLOWED_EXT.test(name)) {
    fail(400, "Tên hoặc định dạng tệp không hợp lệ.");
  }
  if (!Buffer.isBuffer(req.file.buffer) || req.file.buffer.length < 1 || req.file.buffer.length > MAX_FILE_BYTES) {
    fail(400, "Tệp phải có dữ liệu và không quá 200 MB.");
  }
  return { name, size: req.file.buffer.length, bytes: req.file.buffer };
}
async function saveAttachment(db, assignmentId, file) {
  await db.execute(`INSERT INTO class_assignment_attachments (assignment_id, original_name, file_size, file_data)
    VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE original_name = VALUES(original_name),
    file_size = VALUES(file_size), file_data = VALUES(file_data), updated_at = CURRENT_TIMESTAMP`,
    [assignmentId, file.name, file.size, file.bytes]);
}

async function transaction(work) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

async function listAssignments(req, res) {
  try {
    const classId = idOf(req.params.id, "ID lớp");
    await checkReadAccess(pool, classId, req.user);
    const student = req.user.role === "STUDENT";
    const [rows] = await pool.query(
      `SELECT ${columns} FROM class_assignments WHERE class_id = ?${student ? " AND status IN ('PUBLISHED','CLOSED')" : ""} ORDER BY created_at DESC, assignment_id DESC`, [classId]
    );
    if (student) {
      const [submissions] = await pool.query(`SELECT ${submissionColumns}
        FROM class_assignment_submissions s JOIN class_assignments a ON a.assignment_id = s.assignment_id
        WHERE a.class_id = ? AND a.status IN ('PUBLISHED','CLOSED') AND s.student_id = ?`, [classId, req.user.userId]);
      await attachSubmissionFiles(pool, submissions);
      const byId = new Map(submissions.map(item => [item.assignment_id, item]));
      for (const item of rows) item.my_submission = byId.get(item.assignment_id) || null;
    }
    return res.json({ success: true, data: rows });
  } catch (error) { return errorResponse(res, error, "LIST"); }
}

async function getAssignment(req, res) {
  try {
    const classId = idOf(req.params.id, "ID lớp");
    const assignmentId = idOf(req.params.assignmentId, "ID bài tập");
    await checkReadAccess(pool, classId, req.user);
    const item = await loadAssignment(pool, classId, assignmentId);
    if (req.user.role === "STUDENT") {
      if (item.status === "DRAFT") fail(404, "Không tìm thấy bài tập trong lớp này.");
      item.my_submission = await getOwnSubmission(pool, assignmentId, req.user.userId);
    }
    return res.json({ success: true, data: item });
  } catch (error) { return errorResponse(res, error, "DETAIL"); }
}

async function createAssignment(req, res) {
  try {
    const classId = idOf(req.params.id, "ID lớp");
    const fields = parseFields(req.body, true);
    const file = validateAttachment(req);
    const status = own(req.body, "status") ? req.body.status : "PUBLISHED";
    if (!["DRAFT", "PUBLISHED"].includes(status)) fail(400, "Bài tập mới chỉ có thể là bản nháp hoặc đã công bố.");
    const data = await transaction(async (db) => {
      await checkAccess(db, classId, req.user, true);
      if (status === "PUBLISHED" && fields.due_at && Date.parse(fields.due_at.replace(" ", "T") + "Z") <= Date.now()) {
        fail(409, "Hạn nộp phải ở tương lai khi đăng bài.");
      }
      const [result] = await db.query(
        `INSERT INTO class_assignments (class_id, created_by, title, instructions, due_at, max_score, status, published_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'PUBLISHED' THEN UTC_TIMESTAMP() ELSE NULL END)`,
        [classId, req.user.userId, fields.title, fields.instructions, fields.due_at, fields.max_score, status, status]
      );
      if (file) await saveAttachment(db, result.insertId, file);
      return loadAssignment(db, classId, result.insertId);
    });
    return res.status(201).json({ success: true, message: status === "PUBLISHED" ? "Đã giao bài tập." : "Đã tạo bài tập nháp.", data });
  } catch (error) { return errorResponse(res, error, "CREATE"); }
}

async function updateAssignment(req, res) {
  try {
    const classId = idOf(req.params.id, "ID lớp");
    const assignmentId = idOf(req.params.assignmentId, "ID bài tập");
    const fields = parseFields(req.body, false);
    const file = validateAttachment(req);
    const removeFile = req.body.remove_attachment === true;
    if (file && removeFile) fail(400, "Không thể vừa thay thế vừa gỡ tệp.");
    if (!Object.keys(fields).length && !file && !removeFile) fail(400, "Không có nội dung cần cập nhật.");
    const data = await transaction(async (db) => {
      await checkAccess(db, classId, req.user, true);
      const item = await loadAssignment(db, classId, assignmentId, true);
      if (item.status === "CLOSED") fail(409, "Không thể chỉnh sửa bài tập đã đóng.");
      if (own(fields, "max_score") && Number(fields.max_score) !== Number(item.max_score)) {
        const [graded] = await db.query(`SELECT 1 FROM class_assignment_submissions WHERE assignment_id = ? AND score IS NOT NULL LIMIT 1 FOR UPDATE`, [assignmentId]);
        if (graded.length) fail(409, "Không thể đổi điểm tối đa khi đã có bài được chấm.");
      }
      // Column names come only from the fixed whitelist in parseFields.
      const keys = Object.keys(fields);
      if (keys.length) {
        await db.query(`UPDATE class_assignments SET ${keys.map(key => `\`${key}\` = ?`).join(", ")}
          WHERE class_id = ? AND assignment_id = ?`, [...keys.map(key => fields[key]), classId, assignmentId]);
      } else {
        await db.query("UPDATE class_assignments SET updated_at = CURRENT_TIMESTAMP WHERE class_id = ? AND assignment_id = ?", [classId, assignmentId]);
      }
      if (file) await saveAttachment(db, assignmentId, file);
      if (removeFile) await db.query("DELETE FROM class_assignment_attachments WHERE assignment_id = ?", [assignmentId]);
      return loadAssignment(db, classId, assignmentId);
    });
    return res.json({ success: true, message: "Đã cập nhật bài tập.", data });
  } catch (error) { return errorResponse(res, error, "UPDATE"); }
}

async function updateAssignmentStatus(req, res) {
  try {
    const classId = idOf(req.params.id, "ID lớp");
    const assignmentId = idOf(req.params.assignmentId, "ID bài tập");
    if (!isObject(req.body) || Object.keys(req.body).some(key => !["status", "due_at"].includes(key)) || !["PUBLISHED", "CLOSED"].includes(req.body.status)) fail(400, "Trạng thái yêu cầu không hợp lệ.");
    const status = req.body.status;
    const hasDue = own(req.body, "due_at");
    if (status === "CLOSED" && hasDue) fail(400, "Không đổi hạn nộp khi đóng bài.");
    const due = hasDue ? utcDate(req.body.due_at) : null;
    let reopened = false;
    const data = await transaction(async (db) => {
      await checkAccess(db, classId, req.user, true);
      const item = await loadAssignment(db, classId, assignmentId, true);
      if (status === "PUBLISHED") {
        if (!["DRAFT", "CLOSED"].includes(item.status)) fail(409, "Bài tập đã được công bố.");
        reopened = item.status === "CLOSED";
        const effectiveDue = hasDue ? (due ? due.replace(" ", "T") + "Z" : null) : item.due_at;
        if (effectiveDue && Date.parse(effectiveDue) <= Date.now()) fail(409, "Hạn nộp đã qua. Hãy đặt hạn mới hoặc chọn không giới hạn.");
        // Preserve the original publication timestamp when reopening.
        await db.query(`UPDATE class_assignments SET status = 'PUBLISHED',
          published_at = COALESCE(published_at, UTC_TIMESTAMP())${hasDue ? ", due_at = ?" : ""}
          WHERE class_id = ? AND assignment_id = ?`, [...(hasDue ? [due] : []), classId, assignmentId]);
      } else {
        if (item.status !== "PUBLISHED") fail(409, "Chỉ được đóng bài tập đã công bố.");
        await db.query(`UPDATE class_assignments SET status = 'CLOSED' WHERE class_id = ? AND assignment_id = ?`, [classId, assignmentId]);
      }
      return loadAssignment(db, classId, assignmentId);
    });
    return res.json({ success: true, message: status === "PUBLISHED" ? (reopened ? "Đã mở lại bài tập." : "Đã công bố bài tập.") : "Đã đóng bài tập.", data });
  } catch (error) { return errorResponse(res, error, "STATUS"); }
}

async function deleteAssignment(req, res) {
  try {
    const classId = idOf(req.params.id, "ID lớp");
    const assignmentId = idOf(req.params.assignmentId, "ID bài tập");
    await transaction(async (db) => {
      await checkAccess(db, classId, req.user, true);
      const item = await loadAssignment(db, classId, assignmentId, true);
      if (item.status !== "DRAFT") fail(409, "Chỉ được xóa bài tập nháp.");
      await db.query("DELETE FROM class_assignments WHERE class_id = ? AND assignment_id = ?", [classId, assignmentId]);
    });
    return res.json({ success: true, message: "Đã xóa bài tập nháp.", data: { assignment_id: assignmentId } });
  } catch (error) { return errorResponse(res, error, "DELETE"); }
}

async function downloadAttachment(req, res) {
  try {
    const classId = idOf(req.params.id, "ID lớp");
    const assignmentId = idOf(req.params.assignmentId, "ID bài tập");
    await checkReadAccess(pool, classId, req.user);
    const student = req.user.role === "STUDENT";
    const [rows] = await pool.query(`SELECT f.original_name, f.file_data
      FROM class_assignment_attachments f INNER JOIN class_assignments a ON a.assignment_id = f.assignment_id
      WHERE a.class_id = ? AND a.assignment_id = ?${student ? " AND a.status IN ('PUBLISHED','CLOSED')" : ""}`, [classId, assignmentId]);
    if (!rows.length) fail(404, "Bài tập không có tệp đính kèm.");
    res.attachment(rows[0].original_name);
    res.set("Content-Type", "application/octet-stream");
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Cache-Control", "private, no-store");
    return res.send(rows[0].file_data);
  } catch (error) { return errorResponse(res, error, "DOWNLOAD"); }
}

// Run authorization before buffering a multipart body. Mutation handlers recheck
// the same access inside their transaction before committing anything.
async function authorizeUpload(req, res, next) {
  try {
    const classId = idOf(req.params.id, "ID lớp");
    await checkAccess(pool, classId, req.user, true);
    return next();
  } catch (error) { return errorResponse(res, error, "UPLOAD ACCESS"); }
}
module.exports = { listAssignments, getAssignment, createAssignment, updateAssignment, updateAssignmentStatus, deleteAssignment, downloadAttachment, authorizeUpload };

// Shared internal helpers for the submission controller (not HTTP handlers).
module.exports.internals = { pool, own, isObject, fail, idOf, errorResponse, checkAccess, checkReadAccess, loadAssignment, getOwnSubmission, submissionColumns, attachSubmissionFiles, transaction, validateAttachment };
