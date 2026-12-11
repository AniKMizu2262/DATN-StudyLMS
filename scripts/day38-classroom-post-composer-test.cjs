"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const componentPath = path.join(root, "frontend/src/pages/ClassPostsPanel.tsx");
const cssPath = path.join(root, "frontend/src/pages/ClassPostsPanel.css");
const component = fs.readFileSync(componentPath, "utf8");
const css = fs.readFileSync(cssPath, "utf8");

function test(name, fn) {
  try { fn(); console.log(`[PASS] ${name}`); }
  catch (error) { console.error(`[FAIL] ${name}: ${error.message}`); process.exitCode = 1; }
}

test("PDF được xếp hàng tại máy, chưa upload ngay khi chọn", () => {
  const start = component.indexOf("function queueFiles(");
  const end = component.indexOf("function findDocument(", start);
  assert(start >= 0 && end > start, "Không tìm thấy queueFiles");
  const block = component.slice(start, end);
  assert.match(block, /setPendingFiles/);
  assert.doesNotMatch(block, /apiRequest|FormData/);
});

test("PDF mới chỉ upload trong bước đăng bài", () => {
  const start = component.indexOf("async function uploadAndProcessPending");
  const end = component.indexOf("function save(", start);
  assert(start >= 0 && end > start, "Không tìm thấy uploadAndProcessPending");
  const block = component.slice(start, end);
  assert.match(block, /\/documents\/upload/);
  assert.match(block, /\/documents\/\$\{documentId\}\/process/);
  assert.match(block, /status !== "READY"/);
});

test("PDF được gắn vào bài đăng sau khi RAG READY", () => {
  const start = component.indexOf("function save(");
  const end = component.indexOf("async function cancelEditor(", start);
  assert(start >= 0 && end > start, "Không tìm thấy save");
  const block = component.slice(start, end);
  assert.match(block, /await uploadAndProcessPending\(\)/);
  assert.match(block, /document_ids: documentIds/);
  assert.match(block, /request<Post>\(editor === "new"/);
});

test("Phạm vi mặc định là PRIVATE và có lựa chọn PUBLIC", () => {
  assert.match(component, /useState<"PUBLIC" \| "PRIVATE">\("PRIVATE"\)/);
  assert.match(component, /value="PRIVATE"/);
  assert.match(component, /value="PUBLIC"/);
});

test("Giới hạn 10 học liệu và 200 MB mỗi PDF được giữ", () => {
  assert.match(component, /10 - selected\.length - pendingFiles\.length/);
  assert.match(component, /200 \* 1024 \* 1024/);
});

test("Có hộp chọn kho PDF và danh sách tệp đã chọn", () => {
  assert.match(component, /Chọn học liệu từ kho/);
  assert.match(component, /kd-feed__library-item/);
  assert.match(component, /kd-feed__selected-item/);
});

test("Hủy sau khi upload cảnh báo PDF vẫn được giữ trong kho", () => {
  assert.match(component, /PDF đã được lưu vào kho tài liệu/);
  assert.match(component, /Bỏ khỏi bài đăng sẽ không xóa bản PDF trong kho/);
});

test("Giữ thao tác đọc PDF, hỏi AI và bình luận trên bài đăng", () => {
  assert.match(component, /onOpenPdf\(doc\)/);
  assert.match(component, /onAsk\(doc\.document_id, classId\)/);
  assert.match(component, /<Comments post=/);
});

test("CSS có layout responsive cho trình soạn và hộp chọn tài liệu", () => {
  assert.match(css, /\.kd-feed__library-modal/);
  assert.match(css, /\.kd-feed__visibility-options/);
  assert.match(css, /@media \(max-width: 600px\)/);
});

if (process.exitCode) process.exit(process.exitCode);
console.log("\nDay38 source-guard checks: 9/9 PASS");
