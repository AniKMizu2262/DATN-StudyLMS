"use strict";

const pool = require("../config/database");
const fs = require("node:fs/promises");
const path = require("node:path");
const UPLOAD_DIR = path.resolve(__dirname, "../../uploads/documents");
// Chia sẻ lớp có thể áp dụng cho cả PUBLIC và PRIVATE.
// PRIVATE chỉ được sinh viên truy cập nếu đã ghi danh lớp này.
const ELIGIBLE = "d.subject_id = ? AND d.deleted_at IS NULL AND d.status = 'READY' AND d.review_status = 'APPROVED'";

function fail(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  throw error;
}
function id(value) {
  if ((typeof value !== "number" && typeof value !== "string") || !/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) > 4294967295) fail(400, "ID không hợp lệ");
  return Number(value);
}
function body(req, allowed) {
  const b = req.body;
  if (!b || typeof b !== "object" || Array.isArray(b) || Object.keys(b).some(k => !allowed.includes(k))) fail(400, "Dữ liệu không hợp lệ");
  return b;
}
function string(value, max, required = false) {
  if (typeof value !== "string" && !(value === null && !required)) fail(400, "Nội dung không hợp lệ");
  const s = (value || "").trim();
  if ((required && !s) || [...s].length > max) fail(400, `Nội dung phải hợp lệ và không quá ${max} ký tự`);
  return s || null;
}
function documentIds(value) {
  if (!Array.isArray(value) || value.length > 10) fail(400, "Tối đa 10 tài liệu mỗi bài đăng");
  const ids = value.map(v => {
    if (typeof v !== "number" && typeof v !== "string") fail(400, "ID tài liệu không hợp lệ");
    return id(v);
  });
  if (new Set(ids).size !== ids.length) fail(400, "Tài liệu bị trùng");
  return ids;
}
const has = (obj, k) => Object.prototype.hasOwnProperty.call(obj, k);
function ok(res, data, status = 200, extra = {}) { return res.status(status).json({success: true, data, ...extra}); }
function handler(fn) {
  return async (req, res) => {
    try { await fn(req, res); }
    catch (e) {
      if (!e.statusCode) console.error("[CLASS POSTS]", e);
      return res.status(e.statusCode || 500).json({success: false, message: e.statusCode ? e.message : "Không thể xử lý bài đăng lớp học"});
    }
  };
}
// Quyền truy cập giống học liệu lớp Day27. Khóa hàng lớp khi ghi để tuần tự hóa thao tác với lưu trữ lớp.
async function access(db, req, write = false, managerOnly = false) {
  const classId = id(req.params.id);
  const user = req.user;
  if (!user?.userId) fail(401, "Chưa đăng nhập");
  const [rows] = await db.query(`SELECT class_id, subject_id, status FROM classes WHERE class_id = ?${write ? " FOR UPDATE" : ""}`, [classId]);
  const classroom = rows[0];
  if (!classroom) fail(404, "Không tìm thấy lớp học");
  let manager = user.role === "ADMIN";
  let member = manager;
  if (user.role === "TEACHER") {
    const [r] = await db.query(`SELECT 1 FROM class_teachers ct INNER JOIN subject_teachers st ON st.teacher_id = ct.teacher_id AND st.subject_id = ? WHERE ct.class_id = ? AND ct.teacher_id = ? LIMIT 1${write ? " FOR UPDATE" : ""}`, [classroom.subject_id, classId, user.userId]);
    member = manager = r.length > 0;
  } else if (user.role === "STUDENT") {
    const [r] = await db.query(`SELECT 1 FROM class_enrollments WHERE class_id = ? AND student_id = ? LIMIT 1${write ? " FOR UPDATE" : ""}`, [classId, user.userId]);
    member = r.length > 0;
  }
  if (!member || (managerOnly && !manager)) fail(403, "Bạn không có quyền thực hiện thao tác này");
  if (write && classroom.status !== "ACTIVE") fail(409, "Lớp đã lưu trữ, chỉ được xem");
  return {classId, subjectId: classroom.subject_id, manager, userId: Number(user.userId), role: user.role};
}
async function transaction(fn) {
  const db = await pool.getConnection();
  try { await db.beginTransaction(); const result = await fn(db); await db.commit(); return result; }
  catch (e) { await db.rollback(); throw e; }
  finally { db.release(); }
}
async function checkPdf(key) {
  if (typeof key !== "string" || !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\.pdf$/i.test(key)) fail(409, "Đường dẫn PDF không hợp lệ");
  const root = await fs.realpath(UPLOAD_DIR).catch(() => null);
  const file = await fs.realpath(path.resolve(UPLOAD_DIR, ...key.split("/"))).catch(() => null);
  if (!root || !file || !file.startsWith(root + path.sep) || !(await fs.stat(file).catch(() => null))?.isFile()) fail(409, "Không tìm thấy PDF gốc");
}
async function validateDocuments(db, ctx, ids) {
  if (!ids.length) return;
  const shareScope = `(${ELIGIBLE} AND (
    d.visibility = 'PUBLIC'
    OR (? = 'TEACHER' AND d.visibility = 'PRIVATE')
    OR (? = 'ADMIN' AND d.visibility = 'PRIVATE'
        AND d.uploaded_role = 'ADMIN'
        AND d.uploaded_by = ?)
  ))`;
  const [rows] = await db.query(
    `SELECT d.document_id, d.file_key
     FROM documents d
     WHERE ${shareScope}
       AND d.document_id IN (${ids.map(() => "?").join(",")})
     FOR UPDATE`,
    [ctx.subjectId, ctx.role, ctx.role, ctx.userId, ...ids]
  );
  if (rows.length !== ids.length) fail(409, "Chỉ đính kèm học liệu thuộc môn, đã duyệt và được phép chia sẻ vào lớp này");
  for (const doc of rows) await checkPdf(doc.file_key);
}
async function replaceDocuments(db, postId, ids) {
  await db.query("DELETE FROM class_post_documents WHERE post_id = ?", [postId]);
  if (ids.length) await db.query(`INSERT INTO class_post_documents (post_id, document_id) VALUES ${ids.map(() => "(?, ?)").join(",")}`, ids.flatMap(v => [postId, v]));
}
async function requirePost(db, ctx, postId) {
  const [rows] = await db.query("SELECT post_id FROM class_posts WHERE post_id = ? AND class_id = ?", [postId, ctx.classId]);
  if (!rows.length) fail(404, "Không tìm thấy bài đăng trong lớp");
}
const POST_SELECT = `SELECT p.post_id, p.class_id, p.created_by, p.title, p.content, p.created_at, p.updated_at,
  u.full_name AS author_name, u.role AS author_role,
  (SELECT COUNT(*) FROM class_post_comments c WHERE c.post_id = p.post_id) AS comment_count
  FROM class_posts p JOIN users u ON u.user_id = p.created_by`;
async function attachDocuments(db, ctx, rows) {
  if (!rows.length) return [];
  const [docs] = await db.query(`SELECT pd.post_id, d.document_id, d.title, d.document_type, d.file_size, d.visibility FROM class_post_documents pd JOIN documents d ON d.document_id = pd.document_id WHERE ${ELIGIBLE} AND pd.post_id IN (${rows.map(() => "?").join(",")}) ORDER BY pd.document_id`, [ctx.subjectId, ...rows.map(r => r.post_id)]);
  return rows.map(r => ({...r, comment_count: Number(r.comment_count), documents: docs.filter(d => d.post_id === r.post_id).map(({post_id, ...d}) => d)}));
}
async function getPostData(db, ctx, postId) {
  const [rows] = await db.query(`${POST_SELECT} WHERE p.class_id = ? AND p.post_id = ?`, [ctx.classId, postId]);
  if (!rows.length) fail(404, "Không tìm thấy bài đăng trong lớp");
  return (await attachDocuments(db, ctx, rows))[0];
}
const COMMENT_SELECT = `SELECT c.comment_id, c.post_id, c.user_id, c.content, c.created_at, c.updated_at, u.full_name AS author_name, u.role AS author_role FROM class_post_comments c JOIN users u ON u.user_id = c.user_id`;
async function getComment(db, postId, commentId) {
  const [rows] = await db.query(`${COMMENT_SELECT} WHERE c.post_id = ? AND c.comment_id = ?`, [postId, commentId]);
  if (!rows.length) fail(404, "Không tìm thấy bình luận");
  return rows[0];
}

const listPosts = handler(async (req, res) => {
  const ctx = await access(pool, req);
  const before = req.query.before === undefined ? null : id(req.query.before);
  const [rows] = await pool.query(`${POST_SELECT} WHERE p.class_id = ?${before ? " AND p.post_id < ?" : ""} ORDER BY p.post_id DESC LIMIT 21`, before ? [ctx.classId, before] : [ctx.classId]);
  const page = rows.slice(0, 20);
  return ok(res, await attachDocuments(pool, ctx, page), 200, {next_cursor: rows.length > 20 ? page[19].post_id : null});
});
const availableDocuments = handler(async (req, res) => {
  const ctx = await access(pool, req, false, true);
  const shareScope = `(${ELIGIBLE} AND (
    d.visibility = 'PUBLIC'
    OR (? = 'TEACHER' AND d.visibility = 'PRIVATE')
    OR (? = 'ADMIN' AND d.visibility = 'PRIVATE'
        AND d.uploaded_role = 'ADMIN'
        AND d.uploaded_by = ?)
  ))`;
  const [rows] = await pool.query(
    `SELECT d.document_id, d.title, d.document_type, d.file_size, d.visibility
     FROM documents d
     WHERE ${shareScope}
     ORDER BY d.document_id DESC LIMIT 500`,
    [ctx.subjectId, ctx.role, ctx.role, ctx.userId]
  );
  return ok(res, rows);
});
const getPost = handler(async (req, res) => {
  const ctx = await access(pool, req);
  return ok(res, await getPostData(pool, ctx, id(req.params.postId)));
});
const createPost = handler(async (req, res) => {
  const data = await transaction(async db => {
    const ctx = await access(db, req, true, true);
    const b = body(req, ["title", "content", "document_ids"]);
    const title = string(b.title, 255, true);
    const content = has(b, "content") ? string(b.content, 12000) : null;
    const ids = has(b, "document_ids") ? documentIds(b.document_ids) : [];
    await validateDocuments(db, ctx, ids);
    const [r] = await db.query("INSERT INTO class_posts (class_id, created_by, title, content) VALUES (?, ?, ?, ?)", [ctx.classId, ctx.userId, title, content]);
    await replaceDocuments(db, r.insertId, ids);
    return getPostData(db, ctx, r.insertId);
  });
  return ok(res, data, 201);
});
const updatePost = handler(async (req, res) => {
  const data = await transaction(async db => {
    const ctx = await access(db, req, true, true);
    const postId = id(req.params.postId);
    await requirePost(db, ctx, postId);
    const b = body(req, ["title", "content", "document_ids"]);
    if (!Object.keys(b).length) fail(400, "Không có nội dung chỉnh sửa");
    const fields = [], values = [];
    if (has(b, "title")) { fields.push("title = ?"); values.push(string(b.title, 255, true)); }
    if (has(b, "content")) { fields.push("content = ?"); values.push(string(b.content, 12000)); }
    if (has(b, "document_ids")) {
      const ids = documentIds(b.document_ids);
      await validateDocuments(db, ctx, ids);
      await replaceDocuments(db, postId, ids);
    }
    await db.query(`UPDATE class_posts SET ${[...fields, "updated_at = CURRENT_TIMESTAMP"].join(", ")} WHERE class_id = ? AND post_id = ?`, [...values, ctx.classId, postId]);
    return getPostData(db, ctx, postId);
  });
  return ok(res, data);
});
const deletePost = handler(async (req, res) => {
  const data = await transaction(async db => {
    const ctx = await access(db, req, true, true);
    const postId = id(req.params.postId);
    await requirePost(db, ctx, postId);
    await db.query("DELETE FROM class_posts WHERE class_id = ? AND post_id = ?", [ctx.classId, postId]);
    return {post_id: postId};
  });
  return ok(res, data);
});
const listComments = handler(async (req, res) => {
  const ctx = await access(pool, req);
  const postId = id(req.params.postId);
  await requirePost(pool, ctx, postId);
  const after = req.query.after === undefined ? null : id(req.query.after);
  const [rows] = await pool.query(`${COMMENT_SELECT} WHERE c.post_id = ?${after ? " AND c.comment_id > ?" : ""} ORDER BY c.comment_id ASC LIMIT 51`, after ? [postId, after] : [postId]);
  const page = rows.slice(0, 50);
  return ok(res, page, 200, {next_cursor: rows.length > 50 ? page[49].comment_id : null});
});
const createComment = handler(async (req, res) => {
  const data = await transaction(async db => {
    const ctx = await access(db, req, true);
    const postId = id(req.params.postId);
    await requirePost(db, ctx, postId);
    const content = string(body(req, ["content"]).content, 2000, true);
    const [r] = await db.query("INSERT INTO class_post_comments (post_id, user_id, content) VALUES (?, ?, ?)", [postId, ctx.userId, content]);
    return getComment(db, postId, r.insertId);
  });
  return ok(res, data, 201);
});
const updateComment = handler(async (req, res) => {
  const data = await transaction(async db => {
    const ctx = await access(db, req, true);
    const postId = id(req.params.postId), commentId = id(req.params.commentId);
    await requirePost(db, ctx, postId);
    const comment = await getComment(db, postId, commentId);
    if (Number(comment.user_id) !== ctx.userId) fail(403, "Chỉ được sửa bình luận của mình");
    const content = string(body(req, ["content"]).content, 2000, true);
    await db.query("UPDATE class_post_comments SET content = ? WHERE post_id = ? AND comment_id = ?", [content, postId, commentId]);
    return getComment(db, postId, commentId);
  });
  return ok(res, data);
});
const deleteComment = handler(async (req, res) => {
  const data = await transaction(async db => {
    const ctx = await access(db, req, true);
    const postId = id(req.params.postId), commentId = id(req.params.commentId);
    await requirePost(db, ctx, postId);
    const comment = await getComment(db, postId, commentId);
    if (!ctx.manager && Number(comment.user_id) !== ctx.userId) fail(403, "Không có quyền xóa bình luận này");
    await db.query("DELETE FROM class_post_comments WHERE post_id = ? AND comment_id = ?", [postId, commentId]);
    return {comment_id: commentId};
  });
  return ok(res, data);
});
module.exports = {listPosts, availableDocuments, getPost, createPost, updatePost, deletePost, listComments, createComment, updateComment, deleteComment};
