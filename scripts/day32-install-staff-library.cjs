"use strict";
const fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const { createRequire } = require("node:module");
const root = process.cwd();
const ts = createRequire(path.join(root,"frontend/package.json"))("typescript");
const planned = [];
function edit(file, marker, transform) {
  const target = path.join(root,file), old = fs.readFileSync(target,"utf8");
  if(old.includes(marker)) { console.log("SKIP",file); return; }
  const replace = (text, before, after) => {
    const i = text.indexOf(before);
    if(i < 0 || text.indexOf(before,i+before.length) >= 0) throw Error(`Không tìm thấy anchor duy nhất trong ${file}: ${before.slice(0,100)}. Chưa ghi file tích hợp.`);
    return text.slice(0,i)+after+text.slice(i+before.length);
  };
  const result = transform(old.replace(/\r\n/g,"\n"),replace);
  if(!result.includes(marker)) throw Error(`Thiếu marker ${file}`);
  const ast = ts.createSourceFile(file,result,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  if(ast.parseDiagnostics.length) throw Error(ts.flattenDiagnosticMessageText(ast.parseDiagnostics[0].messageText," "));
  planned.push({target,old,result:old.includes("\r\n")?result.replace(/\n/g,"\r\n"):result,file});
}
edit("frontend/src/App.tsx","DAY32 STAFF LIBRARY",(s,r)=>{
  s=r(s,'  const canUseAi =\n    role === "STUDENT" || role === "TEACHER";','  // DAY32 STAFF LIBRARY: backend đã kiểm tra quyền RAG cho cả ba vai trò.\n  const canUseAi =\n    role === "STUDENT" || role === "TEACHER" || role === "ADMIN";');
  s=r(s,'  const canBrowseStudentLibrary =\n    role === "STUDENT";','  const canBrowseStudentLibrary = canUseAi;');
  s=r(s,'        activePage={currentPage}','        activePage={role === "ADMIN" && (currentPage === "documents" || currentPage === "review") ? "student-library" : currentPage}');
  s=r(s,'        ) : currentPage === "student-library" &&\n          canBrowseStudentLibrary ? (','        ) : (currentPage === "student-library" || (role === "ADMIN" && (currentPage === "documents" || currentPage === "review"))) &&\n          canBrowseStudentLibrary ? (');
  s=r(s,'          <StudentLibraryPage\n            token={token}\n            role={user.role}','          <StudentLibraryPage\n            key={`${user.user_id}:${currentPage}`}\n            token={token}\n            role={user.role}\n            initialTab={currentPage === "documents" ? "common" : currentPage === "review" ? "review" : undefined}\n            onManageDocuments={() => handleNavigate("documents")}');
  return s;
});
edit("frontend/src/components/layout/AppLayout.tsx","DAY32 STAFF LIBRARY",(s,r)=>{
  s=r(s,'      label: "Quản lý tài liệu",\n      icon: "folder_open",\n      page: "documents",\n    },','      label: "Quản lý tài liệu",\n      icon: "folder_open",\n      page: "documents",\n    },\n    // DAY32 STAFF LIBRARY\n    { label: "Thư viện tài liệu", icon: "local_library", page: "student-library" },');
  return r(s,'      label: "Tài liệu dùng chung",\n      icon: "folder_shared",\n      page: "documents",\n    },','      label: "Thư viện tài liệu",\n      icon: "local_library",\n      page: "student-library",\n    },\n    { label: "Trợ lý AI", icon: "auto_awesome", page: "ai" },');
});
edit("frontend/src/pages/DocumentsPage.tsx","DAY32 STAFF LIBRARY",(s,r)=>{
  s=r(s,'  mode: "documents" | "review";\n}', '  mode: "documents" | "review";\n  embedded?: boolean; // DAY32 STAFF LIBRARY\n  onEmbeddedBusyChange?: (busy: boolean) => void;\n}');
  s=r(s,'  mode,\n}: Props) {','  mode,\n  embedded = false,\n  onEmbeddedBusyChange,\n}: Props) {');
  s=r(s,'  const review = mode === "review";','  const review = mode === "review";\n  const adminLibrary = admin && embedded && !review;');
  s=r(s,'  const busy = uploading || busyId !== null || libraryBusy || processingId !== null;','  const busy = uploading || busyId !== null || libraryBusy || processingId !== null;\n  useEffect(() => { onEmbeddedBusyChange?.(busy); }, [busy, onEmbeddedBusyChange]);');
  s=r(s,'    if (!teacher) return;\n    const controller = new AbortController();\n    setTrashLoaded(false);','    if (!teacher && !adminLibrary) return;\n    const controller = new AbortController();\n    setTrashLoaded(false);');
  s=r(s,'  }, [teacher, token, reloadKey]);','  }, [teacher, adminLibrary, token, reloadKey]);');
  s=r(s,'    : managed, [managed, teacher]);','    : admin && embedded && review ? managed.filter(doc => doc.review_status !== "PENDING" && (!doc.uploaded_role || doc.uploaded_role === "STUDENT" || doc.review_status === "REJECTED")) : managed, [managed, teacher, admin, embedded, review]);');
  s=r(s,'{teacher ? "Quản lý tài liệu" : review ? "Kiểm duyệt học liệu" : "Tài liệu dùng chung"}','{teacher ? "Quản lý tài liệu" : review ? "Kiểm duyệt học liệu" : adminLibrary ? "Tài liệu quản lý" : "Tài liệu dùng chung"}');
  s=r(s,'{teacher && <button type="button" className="kd-documents__primary" disabled={busy} onClick={() => { setTab("library"); setShowUpload(true); }}>','{(teacher || adminLibrary) && <button type="button" className="kd-documents__primary" disabled={busy} onClick={() => { setTab("library"); setShowUpload(true); }}>');
  s=r(s,'      {teacher && <>\n        <div className="kd-teacher-docs__summary">','      {(teacher || adminLibrary) && <>\n        <div className="kd-teacher-docs__summary">');
  s=r(s,'          ] as const).map(item => <button key={item.id}', '          ] as const).filter(item => teacher || item.id !== "review").map(item => <button key={item.id}');
  s=r(s,'{((!teacher && !review) || (teacher && tab === "library" && showUpload)) && (','{((!teacher && !review && !adminLibrary) || ((teacher || adminLibrary) && tab === "library" && showUpload)) && (');
  s=r(s,'{teacher && <div className="kd-teacher-docs__form-close">','{(teacher || adminLibrary) && <div className="kd-teacher-docs__form-close">');
  s=r(s,'      {teacher && tab !== "review" && <CourseMaterialsPage','      {(teacher || adminLibrary) && tab !== "review" && <CourseMaterialsPage');
  s=r(s,'        view={tab === "trash" ? "trash" : "active"}','        view={tab === "trash" ? "trash" : "active"}\n        admin={adminLibrary}');
  s=r(s,'      {(!teacher || tab === "review") && <>','      {(!teacher && !adminLibrary || tab === "review") && <>');
  return s;
});
edit("frontend/src/pages/CourseMaterialsPage.tsx","DAY32 STAFF LIBRARY",(s,r)=>{
  s=r(s,'  view: "active" | "trash";','  view: "active" | "trash";\n  admin?: boolean; // DAY32 STAFF LIBRARY');
  s=r(s,'  token, view, subjects, documents, trashed, loading, loadError, busy,','  token, view, subjects, documents, trashed, loading, loadError, busy, admin = false,');
  s=r(s,'"Tìm kiếm và quản lý tài liệu đã kiểm duyệt theo môn phụ trách."','admin ? "Quản lý tài liệu dùng chung và tài liệu do ADMIN đăng trong lớp." : "Tìm kiếm và quản lý tài liệu đã kiểm duyệt theo môn phụ trách."');
  s=r(s,'      <label className="kd-documents__field"><span>Môn học</span><select','      {!admin && <label className="kd-documents__field"><span>Môn học</span><select');
  s=r(s,'      </select></label>\n      {!trash','      </select></label>}\n      {!trash');
  return s;
});
const backup = fs.mkdtempSync(path.join(os.tmpdir(),"kd-day32-staff-library-"));
for(const item of planned){const target=path.join(backup,item.file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,item.old);}
try {for(const item of planned){fs.writeFileSync(item.target,item.result);console.log("PATCHED",item.file);}} catch(e){for(const item of planned)fs.writeFileSync(item.target,item.old);throw e;}
console.log("Backup:",backup);
console.log("DAY32 STAFF LIBRARY AND ADMIN AI COMPLETE");
