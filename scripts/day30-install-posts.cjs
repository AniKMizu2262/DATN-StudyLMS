"use strict";
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
// Run from repository root, irrespective of where the script is located.
const root = process.cwd();
const file = path.join(root, "backend/src/routes/class.routes.js");
for (const relative of ["backend/src/routes/classPosts.routes.js", "backend/src/controllers/classPosts.controller.js"]) {
  if (!fs.existsSync(path.join(root, relative))) throw new Error(`Missing ${relative}. Extract ZIP at repository root.`);
}
const original = fs.readFileSync(file, "utf8");
const mount = 'router.use("/:id/posts", require("./classPosts.routes"));';
if (original.includes(mount)) { console.log("DAY30 CLASS POSTS ALREADY MOUNTED"); process.exit(0); }
if (original.includes("classPosts.routes") || /["']\/:id\/posts["']/.test(original)) throw new Error("Existing posts mount found; inspect manually. No changes made.");
const anchor = /router\.use\(\s*verifyToken\s*\)\s*;/g;
if ([...original.matchAll(anchor)].length !== 1) throw new Error("Expected one verifyToken middleware. No changes made.");
const newline = original.includes("\r\n") ? "\r\n" : "\n";
const next = original.replace(anchor, match => match + newline + mount);
const backup = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "kdocument-day30-posts-")), "class.routes.js");
fs.writeFileSync(backup, original, "utf8");
fs.writeFileSync(file, next, "utf8");
console.log("Backup: " + backup);
console.log("DAY30 CLASS POSTS INTEGRATION COMPLETE");
