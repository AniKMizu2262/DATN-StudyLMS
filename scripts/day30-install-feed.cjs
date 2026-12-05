"use strict";
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const root = process.cwd();
const filename = path.join(root, 'frontend/src/pages/RoleDashboard.tsx');
const original = fs.readFileSync(filename, 'utf8');
let source = original.replace(/\r\n/g, '\n');
if (source.includes('<ClassPostsPanel')) { console.log('Feed already installed. No changes.'); process.exit(0); }
function replaceOnce(before, after) {
  if (source.split(before).length !== 2) throw new Error('Unexpected dashboard structure: ' + before.slice(0, 120) + '. No changes made.');
  source = source.replace(before, () => after);
}
replaceOnce('import ClassAssignmentsPanel from "./ClassAssignmentsPanel";', 'import ClassAssignmentsPanel from "./ClassAssignmentsPanel";\nimport ClassPostsPanel from "./ClassPostsPanel";');
replaceOnce('const openPdf = (doc: LearningDocument) => {', 'const openPdf = (doc: Pick<LearningDocument, "document_id" | "title">) => {');
replaceOnce('                  Tài liệu học tập\n                </button>', '                  Bài đăng &amp; Học liệu\n                </button>');
replaceOnce('              {activeTab === "materials" && (\n                <div className="kd-classroom__panel">', `              {activeTab === "materials" && (
                <div className="kd-classroom__panel">
                  <ClassPostsPanel
                    key={\x60\x24{user.user_id}:\x24{classDetail.class_id}\x60}
                    token={token}
                    classId={classDetail.class_id}
                    userId={user.user_id}
                    manager={isManager}
                    archived={classDetail.status === "ARCHIVED"}
                    onOpenPdf={openPdf}
                    onAsk={onOpenAssistant}
                    onLibrary={role === "TEACHER" ? () => onNavigate("documents") : undefined}
                  />
                  <details className="kd-feed-legacy">
                    <summary>Học liệu đã gắn trước đây ({documents.length})</summary>
                    <div>`);
replaceOnce('                </div>\n              )}\n\n              {/* TAB BÀI TẬP */}', '                    </div>\n                  </details>\n                </div>\n              )}\n\n              {/* TAB BÀI TẬP */}');
for (const name of ['ClassPostsPanel.tsx','ClassPostsPanel.css']) if (!fs.existsSync(path.join(path.dirname(filename),name))) throw new Error('Missing ' + name + '. Extract ZIP first.');
const backup = fs.mkdtempSync(path.join(os.tmpdir(), 'kdocument-feed-'));
fs.writeFileSync(path.join(backup,'RoleDashboard.tsx'), original);
fs.writeFileSync(filename, original.includes('\r\n') ? source.replace(/\n/g,'\r\n') : source, 'utf8');
console.log('Backup:', backup);
console.log('DAY30 CLASSROOM FEED INTEGRATION COMPLETE');
