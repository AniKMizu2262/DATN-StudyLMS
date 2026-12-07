"use strict";
const pool = require("../config/database");
function problem(status, message) { return Object.assign(new Error(message), {statusCode: status}); }
function parseId(value) {
  if (!["string", "number"].includes(typeof value) || !/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) > 4294967295) throw problem(400, "ID không hợp lệ.");
  return Number(value);
}
async function categoryId(value) {
  if (value === undefined || value === null || value === "") return null;
  const id = parseId(value);
  const [rows] = await pool.query("SELECT category_id FROM document_categories WHERE category_id = ?", [id]);
  if (!rows.length) throw problem(400, "Danh mục không tồn tại.");
  return id;
}
module.exports = {parseId, categoryId, problem};
