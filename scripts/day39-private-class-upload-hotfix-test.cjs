"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = process.cwd();
const files = [
  "backend/src/controllers/document.controller.js",
  "backend/src/controllers/classMaterials.controller.js",
  "backend/src/controllers/classPosts.controller.js",
  "backend/src/routes/document.routes.js",
  "backend/src/services/ragAccess.service.js",
];
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
let passed = 0;
function test(name, fn) { fn(); passed++; console.log(`[PASS ${passed}] ${name}`); }

for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", path.join(root, file)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`${file}: ${result.stderr || result.stdout}`);
}
test("5 backend JavaScript files pass node --check", () => {});

const documentController = read(files[0]);
test("class upload no longer rejects PRIVATE with the old public-only error", () => {
  assert.doesNotMatch(documentController, /Học liệu đăng lớp phải công khai/);
  assert.match(documentController, /!\["PUBLIC", "PRIVATE"\]\.includes\(visibility\)/);
  assert.match(documentController, /const visibility = student \? "PRIVATE" : requestedVisibility/);
});
test("private PDF reading requires an actual class share and enrollment", () => {
  assert.match(documentController, /const isStudentClassDocument = async/);
  assert.match(documentController, /class_enrollments/);
  assert.match(documentController, /class_materials/);
  assert.match(documentController, /class_post_documents/);
  assert.match(documentController, /document\.visibility === "PRIVATE"/);
  assert.match(documentController, /await isStudentClassDocument\(document, user, db\)/);
});

test("class post APIs accept PRIVATE for a responsible teacher", () => {
  const source = read(files[2]);
  assert.match(source, /const ELIGIBLE = "d\.subject_id = \? AND d\.deleted_at IS NULL AND d\.status = 'READY' AND d\.review_status = 'APPROVED'"/);
  assert.match(source, /\? = 'TEACHER' AND d\.visibility = 'PRIVATE'/);
  assert.match(source, /validateDocuments\(db, ctx, ids\)/);
  assert.doesNotMatch(source, /Chỉ đính kèm tài liệu công khai/);
});

test("class material APIs accept PRIVATE and restrict ADMIN private scope", () => {
  const source = read(files[1]);
  assert.match(source, /visibility = 'PRIVATE'/);
  assert.match(source, /uploaded_role = 'ADMIN'/);
  assert.match(source, /uploaded_by = \?/);
});

test("Day37 RAG checks exact class context for PRIVATE documents", () => {
  const source = read(files[4]);
  assert.match(source, /const checkDocumentRagAccess = async \(documentId, user, classId\)/);
  assert.match(source, /class_enrollments/);
  assert.match(source, /class_teachers/);
  assert.match(source, /class_post_documents/);
  assert.match(source, /classId === null/);
});

// Mock the database so canReadDocument and RAG access are exercised without MySQL.
const dbPath = require.resolve(path.join(root, "backend/src/config/database.js"));
let dbRows = [];
const calls = [];
const fakePool = { query: async (sql, params = []) => { calls.push({ sql: String(sql), params }); return [dbRows, []]; } };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakePool };
const { canReadDocument } = require(path.join(root, "backend/src/controllers/document.controller.js"));
const { checkDocumentRagAccess } = require(path.join(root, "backend/src/services/ragAccess.service.js"));

(async () => {
  const privateDoc = { document_id: 44, subject_id: 8, visibility: "PRIVATE", status: "READY", review_status: "APPROVED", deleted_at: null };
  dbRows = [{ document_id: 44 }]; calls.length = 0;
  assert.equal(await canReadDocument(privateDoc, { userId: 20, role: "STUDENT" }), true);
  assert.match(calls[0].sql, /class_enrollments/);
  assert.match(calls[0].sql, /class_post_documents/);
  assert.deepEqual(calls[0].params, [8, 20, 44, 44]);
  passed++; console.log(`[PASS ${passed}] enrolled student can read a shared PRIVATE PDF`);

  dbRows = []; calls.length = 0;
  assert.equal(await canReadDocument(privateDoc, { userId: 21, role: "STUDENT" }), false);
  passed++; console.log(`[PASS ${passed}] student outside the share is denied PRIVATE PDF`);

  dbRows = [{ document_id: 44, visibility: "PRIVATE" }]; calls.length = 0;
  const ragDoc = await checkDocumentRagAccess(44, { userId: 20, role: "STUDENT" }, 12);
  assert.equal(ragDoc.document_id, 44);
  assert.deepEqual(calls[0].params, [44, 12, 20]);
  assert.match(calls[0].sql, /class_enrollments/);
  assert.match(calls[0].sql, /class_post_documents/);
  passed++; console.log(`[PASS ${passed}] RAG accepts PRIVATE PDF only in the selected class context`);

  dbRows = []; calls.length = 0;
  const denied = await checkDocumentRagAccess(44, { userId: 21, role: "STUDENT" }, 12);
  assert.equal(denied, null);
  passed++; console.log(`[PASS ${passed}] RAG denies student outside the selected class`);

  console.log(`\nDay39 private classroom hotfix: ${passed}/10 checks passed.`);
})().catch((error) => { console.error(error); process.exitCode = 1; });
