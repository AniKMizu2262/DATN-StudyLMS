"use strict";
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { createRequire } = require("node:module");

const root = process.cwd();
const frontend = path.join(root, "frontend");
if (!fs.existsSync(path.join(frontend, "package.json"))) throw Error("Run from the Kdocument repository root.");
const ts = createRequire(path.join(frontend, "package.json"))("typescript");
const base = path.join(frontend, "src");
const mappings = {
  "pages/AdminUsersPage.tsx": [
    [/Hạ tài khoản/, '{ title: "Thay đổi vai trò", confirmLabel: "Hạ vai trò", tone: "danger" }'],
    [/Bạn chắc chắn muốn/, '{ title: active ? "Vô hiệu hóa tài khoản" : "Kích hoạt tài khoản", confirmLabel: active ? "Vô hiệu hóa" : "Kích hoạt lại", tone: active ? "danger" : "primary" }'],
  ],
  "pages/AdminTeacherRequestsPage.tsx": [[/APPROVED/, '{ title: decision === "APPROVED" ? "Duyệt hồ sơ giảng viên" : "Từ chối hồ sơ", confirmLabel: decision === "APPROVED" ? "Duyệt hồ sơ" : "Từ chối", tone: decision === "APPROVED" ? "primary" : "danger" }']],
  "pages/SubjectsPage.tsx": [[/Gỡ/, '{ title: "Gỡ giảng viên", confirmLabel: "Gỡ phân công", tone: "danger" }']],
  "pages/RoleDashboard.tsx": [
    [/Lưu trữ lớp/, '{ title: "Lưu trữ lớp học", confirmLabel: "Lưu trữ" }'],
    [/khỏi lớp/, '{ title: "Gỡ học liệu", confirmLabel: "Gỡ khỏi lớp", tone: "danger" }'],
  ],
  "pages/AccountSettingsPage.tsx": [[/Xóa ảnh/, '{ title: "Xóa ảnh đại diện", confirmLabel: "Xóa ảnh", tone: "danger" }']],
  "components/RagChat.tsx": [[/Xóa hội thoại/, '{ title: "Xóa hội thoại", confirmLabel: "Xóa hội thoại", tone: "danger" }']],
  "pages/ClassAssignmentsPanel.tsx": [
    [/Đóng bài/, '{ title: "Đóng bài tập", confirmLabel: "Đóng bài" }'],
    [/Xóa vĩnh viễn/, '{ title: "Xóa bài tập nháp", confirmLabel: "Xóa bài", tone: "danger" }'],
  ],
  "pages/ClassPostsPanel.tsx": [
    [/Xóa bình luận/, '{ title: "Xóa bình luận", confirmLabel: "Xóa bình luận", tone: "danger" }'],
    [/Xóa bài đăng/, '{ title: "Xóa bài đăng", confirmLabel: "Xóa bài đăng", tone: "danger" }'],
  ],
};
const changes = [];
function parse(file, source) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  if (ast.parseDiagnostics.length) throw Error(`Syntax error in ${file}: ${ts.flattenDiagnosticMessageText(ast.parseDiagnostics[0].messageText, " ")}`);
  return ast;
}
for (const [relative, entries] of Object.entries(mappings)) {
  const file = path.join(base, relative);
  const source = fs.readFileSync(file, "utf8");
  const ast = parse(file, source);
  const calls = [];
  let existing = 0;
  function visit(node) {
    if (ts.isCallExpression(node)) {
      const expr = node.expression;
      if (ts.isPropertyAccessExpression(expr) && expr.expression.getText(ast) === "window" && expr.name.text === "confirm") calls.push(node);
      if (ts.isIdentifier(expr) && expr.text === "confirmAction") existing++;
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  if (!calls.length && existing === entries.length) { console.log("ALREADY PATCHED", relative); continue; }
  if (calls.length !== entries.length || existing) throw Error(`Unexpected confirmation count in ${relative}. No changes made.`);
  const edits = [];
  const madeAsync = new Set();
  calls.forEach((call, i) => {
    const [expected, options] = entries[i];
    if (call.arguments.length !== 1 || !expected.test(call.arguments[0].getText(ast))) throw Error(`Unexpected confirmation in ${relative}. No changes made.`);
    let fn = call.parent;
    while (fn && !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) || ts.isFunctionDeclaration(fn) || ts.isMethodDeclaration(fn))) fn = fn.parent;
    if (!fn) throw Error(`No enclosing function in ${relative}`);
    if (!fn.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword)) {
      if (!ts.isArrowFunction(fn) || !ts.isJsxExpression(fn.parent) || !ts.isJsxAttribute(fn.parent.parent) || fn.parent.parent.name.getText(ast) !== "onClick") throw Error(`Non-async handler in ${relative}. No changes made.`);
      if (!madeAsync.has(fn)) { edits.push({ start: fn.getStart(ast), end: fn.getStart(ast), value: "async " }); madeAsync.add(fn); }
    }
    edits.push({start: call.getStart(ast), end: call.end, value: `(await confirmAction(${call.arguments[0].getText(ast)}, ${options}))`});
  });
  const importPath = relative.startsWith("components/") ? "./confirmAction" : "../components/confirmAction";
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const insert = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  edits.push({start: insert, end: insert, value: `import { confirmAction } from "${importPath}";${eol}`});
  let result = source;
  for (const edit of edits.sort((a,b) => b.start-a.start)) result = result.slice(0, edit.start) + edit.value + result.slice(edit.end);
  parse(file, result);
  changes.push({file, source, result});
}
// New files are installed alongside this script; don't overwrite a modified shared component.
for (const name of ["confirmAction.ts", "ConfirmAction.css"]) {
  const file = path.join(base, "components", name);
  const result = fs.readFileSync(path.join(__dirname, "day31-confirm-assets", name), "utf8");
  const source = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  if (source !== null && source !== result) throw Error(`Existing shared file differs: ${file}. No changes made.`);
  if (source === null) changes.push({file, source, result});
}
if (!changes.length) { console.log("DAY31 CUSTOM CONFIRM COMPLETE (already installed)"); process.exit(0); }
const backup = fs.mkdtempSync(path.join(os.tmpdir(), "kdocument-day31-confirm-"));
for (const item of changes) if (item.source !== null) {
  const target = path.join(backup, path.relative(root, item.file));
  fs.mkdirSync(path.dirname(target), {recursive:true}); fs.writeFileSync(target, item.source);
}
const written = [];
try {
  for (const item of changes) { written.push(item); fs.writeFileSync(item.file, item.result); console.log(item.source === null ? "CREATED" : "PATCHED", path.relative(root, item.file)); }
} catch (error) {
  for (const item of written.reverse()) { if (item.source === null) fs.rmSync(item.file, {force:true}); else fs.writeFileSync(item.file, item.source); }
  throw error;
}
console.log("Backup:", backup);
console.log("DAY31 CUSTOM CONFIRM COMPLETE");
