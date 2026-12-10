#!/usr/bin/env node
"use strict";

// Day36 regression checks: class-scoped PRIVATE access and student navigation.
// Uses a mocked MySQL pool; no database or external API is modified.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const databasePath = path.resolve(root, "backend/src/config/database.js");

let queryMode = "allow";
const calls = [];
const fakePool = {
  async query(sql, params = []) {
    calls.push({ sql: String(sql), params });
    return queryMode === "allow" ? [[{ document_id: 12 }]] : [[]];
  },
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (parent?.filename) {
    try {
      if (Module._resolveFilename(request, parent) === databasePath) return fakePool;
    } catch {
      // Continue with Node's normal resolver for unrelated modules.
    }
  }
  return originalLoad.call(this, request, parent, isMain);
};

const { canReadDocument } = require("../backend/src/controllers/document.controller");
const { checkDocumentRagAccess } = require("../backend/src/services/ragAccess.service");

const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const countParams = (sql) => (sql.match(/\?/g) || []).length;

async function main() {
  const publicReady = {
    document_id: 1,
    subject_id: 5,
    visibility: "PUBLIC",
    status: "READY",
    review_status: "APPROVED",
    deleted_at: null,
  };

  calls.length = 0;
  assert.equal(await canReadDocument(publicReady, { userId: 9, role: "STUDENT" }), true);
  assert.equal(calls.length, 0);
  console.log("PASS: PUBLIC + READY + APPROVED stays system-wide");

  const privateReady = {
    document_id: 12,
    subject_id: 5,
    visibility: "PRIVATE",
    status: "READY",
    review_status: "APPROVED",
    deleted_at: null,
  };

  calls.length = 0;
  queryMode = "allow";
  assert.equal(await canReadDocument(privateReady, { userId: 9, role: "STUDENT" }), true);
  assert.match(calls[0].sql, /class_enrollments/);
  assert.match(calls[0].sql, /class_materials/);
  assert.match(calls[0].sql, /class_post_documents/);
  assert.equal(countParams(calls[0].sql), calls[0].params.length);
  console.log("PASS: PRIVATE class material is readable by an enrolled member");

  calls.length = 0;
  queryMode = "deny";
  assert.equal(await canReadDocument(privateReady, { userId: 9, role: "STUDENT" }), false);
  console.log("PASS: PRIVATE material is denied without a matching class share");

  calls.length = 0;
  assert.equal(await canReadDocument({
    ...privateReady,
    status: "PENDING",
  }, { userId: 9, role: "STUDENT" }), false);
  assert.equal(calls.length, 0);
  console.log("PASS: PRIVATE material is denied until READY");

  calls.length = 0;
  queryMode = "allow";
  const ragDoc = await checkDocumentRagAccess(12, { userId: 9, role: "STUDENT" });
  assert.equal(ragDoc.document_id, 12);
  assert.match(calls[0].sql, /class_enrollments/);
  assert.match(calls[0].sql, /class_post_documents/);
  assert.equal(countParams(calls[0].sql), calls[0].params.length);
  assert.equal(calls[0].params.length, 7);
  console.log("PASS: RAG authorization checks class membership and both share paths");

  calls.length = 0;
  queryMode = "deny";
  assert.equal(await checkDocumentRagAccess(12, { userId: 9, role: "STUDENT" }), null);
  console.log("PASS: RAG denies PRIVATE material when no class share exists");

  const classMaterials = read("backend/src/controllers/classMaterials.controller.js");
  assert.match(classMaterials, /d\.visibility = 'PUBLIC'/);
  assert.match(classMaterials, /d\.visibility = 'PRIVATE'/);
  assert.match(classMaterials, /uploaded_role = 'ADMIN'/);

  const classPosts = read("backend/src/controllers/classPosts.controller.js");
  assert.match(classPosts, /d\.visibility = 'PRIVATE'/);
  assert.match(classPosts, /class_post_documents/);
  assert.match(classPosts, /uploaded_role = 'ADMIN'/);
  console.log("PASS: class material and class post share queries support PRIVATE with role scope");

  const docsRoutes = read("backend/src/routes/document.routes.js");
  assert.match(docsRoutes, /let accessCondition = "d\.visibility = 'PUBLIC'"/);
  const libraryRoutes = read("backend/src/routes/library.routes.js");
  assert.match(libraryRoutes, /const eligible = .*visibility = 'PUBLIC'/);
  console.log("PASS: student global library and global AI catalog remain PUBLIC-only");

  const appLayout = read("frontend/src/components/layout/AppLayout.tsx");
  const studentMenu = appLayout.match(/STUDENT:\s*\[([\s\S]*?)\],\s*TEACHER:/)?.[1] || "";
  assert.match(studentMenu, /Lớp học của tôi/);
  assert.doesNotMatch(studentMenu, /page:\s*"subjects"/);
  const app = read("frontend/src/App.tsx");
  assert.match(app, /if \(page === "subjects"\) return role !== "STUDENT"/);
  const studentLibrary = read("frontend/src/pages/StudentLibraryPage.tsx");
  assert.match(studentLibrary, /student\?\[\["library","Tài liệu công khai"\],\["contributions","Đóng góp của tôi"\]\]/);
  console.log("PASS: student navigation is Classroom + public library, not subject discovery");

  const approvalUi = read("frontend/src/pages/DocumentsPage.tsx");
  assert.match(approvalUi, /doc\.uploaded_role === "STUDENT"\s*\?\s*"COURSE"/);
  const contributionUi = read("frontend/src/pages/StudentContributionsPanel.tsx");
  assert.match(contributionUi, /body\.append\("visibility", "PRIVATE"\)/);
  assert.match(contributionUi, /giảng viên phụ trách sẽ quyết định/i);
  console.log("PASS: student contributions default private and reviewer chooses publication scope");

  const ragChat = read("frontend/src/components/RagChat.tsx");
  assert.match(ragChat, /`\/documents\/\$\{targetDocumentId\}`/);
  console.log("PASS: classroom handoff can load metadata for a permitted PRIVATE document");

  const classPostsPanel = read("frontend/src/pages/ClassPostsPanel.tsx");
  assert.match(classPostsPanel, /useState<"PUBLIC" \| "PRIVATE">\("PRIVATE"\)/);
  assert.match(classPostsPanel, /body\.append\("visibility", uploadVisibility\)/);
  assert.match(classPostsPanel, /Chỉ chia sẻ trong lớp này/);
  const roleDashboard = read("frontend/src/pages/RoleDashboard.tsx");
  assert.match(roleDashboard, /Tài liệu PRIVATE chỉ truy cập được sau khi được chia sẻ vào lớp/);
  console.log("PASS: classroom upload defaults PRIVATE and lets teacher/admin explicitly publish");

  const documentController = read("backend/src/controllers/document.controller.js");
  assert.match(documentController, /const visibility = student \? "PRIVATE" : requestedVisibility/);
  assert.match(documentController, /!\["PUBLIC", "PRIVATE"\]\.includes\(visibility\)/);
  assert.match(documentController, /Tài liệu dùng chung phải được công khai toàn hệ thống/);
  console.log("PASS: backend forces student submissions PRIVATE and supports explicit class upload scope");

  console.log("\nDay36 mock regression checks: ALL PASS");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
