"use strict";
// Run from any directory: resolve the project root relative to this script.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const changes = [];
function replaceOnce(source, before, after, label) {
  if (source.includes(after)) return source;
  const hits = source.split(before).length - 1;
  if (hits !== 1) throw new Error(`${label}: expected one anchor, found ${hits}. No integration files written.`);
  return source.replace(before, () => after);
}
function edit(file, editSource) {
  const original = read(file);
  // Existing Windows files may use CRLF; preserve their line-ending style.
  const source = original.replace(/\r\n/g, "\n");
  const result = editSource(source);
  if (result !== source) changes.push([file, original.includes("\r\n") ? result.replace(/\n/g, "\r\n") : result]);
}
edit("frontend/src/components/layout/AppLayout.tsx", s => {
  s = replaceOnce(s, '  | "admin-users"\n', '  | "admin-users"\n  | "admin-permissions"\n  | "admin-statistics"\n', "AppPage");
  s = replaceOnce(s, '      label: "Phân quyền",\n      icon: "admin_panel_settings",', '      label: "Phân quyền",\n      icon: "admin_panel_settings",\n      page: "admin-permissions",', "Permissions menu");
  s = replaceOnce(s, '      label: "Thống kê",\n      icon: "bar_chart",', '      label: "Thống kê",\n      icon: "bar_chart",\n      page: "admin-statistics",', "Statistics menu");
  return replaceOnce(s, '    case "admin-users":', '    case "admin-permissions":\n      return "Phân quyền";\n\n    case "admin-statistics":\n      return "Thống kê hệ thống";\n\n    case "admin-users":', "Page titles");
});
edit("frontend/src/App.tsx", s => {
  s = replaceOnce(s, 'import AdminUsersPage from "./pages/AdminUsersPage";', 'import AdminUsersPage from "./pages/AdminUsersPage";\nimport AdminOverviewPage, { AdminPermissionsPage } from "./pages/AdminOverviewPage";', "Admin page imports");
  s = replaceOnce(s, '  "admin-users",\n', '  "admin-users",\n  "admin-permissions",\n  "admin-statistics",\n', "Persisted page list");
  s = replaceOnce(s, '      page === "admin-users"\n', '      page === "admin-users" ||\n      page === "admin-permissions" ||\n      page === "admin-statistics"\n', "Admin-only page guard");
  return replaceOnce(s, '        ) : currentPage === "admin-users" &&', '        ) : currentPage === "admin-permissions" &&\n          canManageUsers ? (\n          <AdminPermissionsPage token={token} />\n        ) : currentPage === "admin-statistics" &&\n          canManageUsers ? (\n          <AdminOverviewPage token={token} />\n        ) : currentPage === "admin-users" &&', "Admin page rendering");
});
// Mount next to the existing protected admin users API, before the 404 handler.
const candidates = ["backend/src/server.js", "backend/src/app.js"].filter(f => fs.existsSync(path.join(root, f)));
const anchor = /\b(app)\.use\(\s*(["'])\/api\/admin\/users\2\s*,[^;]+\);/g;
const matches = candidates.flatMap(file => Array.from(read(file).matchAll(anchor), match => ({ file, match })));
if (matches.length !== 1) throw new Error(`Expected exactly one /api/admin/users mount in server.js/app.js; found ${matches.length}. No integration files written.`);
const server = matches[0].file;
edit(server, s => {
  const mount = 'app.use("/api/admin/overview", require("./routes/adminOverview.routes"));';
  if (s.includes(mount)) return s;
  if (s.includes("/api/admin/overview")) throw new Error("Existing overview mount differs. No integration files written.");
  return s.replace(anchor, matched => `${matched}\n${mount}`);
});
for (const [file, result] of changes) {
  fs.writeFileSync(path.join(root, file), result, "utf8");
  console.log(`PATCHED ${file}`);
}
console.log(changes.length ? "DAY30 ADMIN INTEGRATION COMPLETE" : "DAY30 ADMIN ALREADY INTEGRATED");
