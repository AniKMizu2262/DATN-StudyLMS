"use strict";
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),cp=require("node:child_process");
const {createRequire}=require("node:module");
const root=process.cwd();
const ts=(()=>{try{return createRequire(path.join(root,"frontend/package.json"))("typescript");}catch(e){throw Error("Thiếu TypeScript trong frontend. Chạy npm install trong frontend trước.");}})();
const planned=new Map();
function edit(file, marker, transform){const p=path.join(root,file);const original=fs.readFileSync(p,"utf8");if(original.includes(marker)){console.log("SKIP",file);return;}const normalized=original.replace(/\r\n/g,"\n");function replace(s,old,next){const i=s.indexOf(old);if(i<0||s.indexOf(old,i+old.length)>=0)throw Error(`Anchor không duy nhất trong ${file}: ${old.slice(0,100)}. Chưa ghi các file tích hợp.`);return s.slice(0,i)+next+s.slice(i+old.length);}const result=transform(normalized,replace);if(!result.includes(marker))throw Error("Missing marker "+file);if(file.endsWith(".tsx")){const ast=ts.createSourceFile(file,result,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);if(ast.parseDiagnostics.length)throw Error(ts.flattenDiagnosticMessageText(ast.parseDiagnostics[0].messageText," "));}else{const check=cp.spawnSync(process.execPath,["--check"],{input:result,encoding:"utf8"});if(check.status!==0)throw Error(check.stderr);}planned.set(p,{original,result:original.includes("\r\n")?result.replace(/\n/g,"\r\n"):result});}
edit("backend/src/routes/document.routes.js","DAY32 LIBRARY ROUTER",(s,r)=>r(s,'router.get("/accessible", verifyToken, allRoles, async (req, res) => {','// DAY32 LIBRARY ROUTER: routes phải đứng trước /:id.\nrouter.use("/library", verifyToken, allRoles, require("./library.routes"));\n\nrouter.get("/accessible", verifyToken, allRoles, async (req, res) => {'));
edit("backend/src/controllers/document.controller.js","DAY32 LIBRARY CATEGORY",(s,r)=>{
  s=r(s,'        const reviewStatus = student ? "PENDING" : "APPROVED";',`        // DAY32 LIBRARY CATEGORY: tài liệu theo môn kế thừa lĩnh vực của môn.
        let libraryCategory = null;
        if (req.body?.category_id !== undefined && req.body.category_id !== "" && req.body.category_id !== null) {
            if (subjectId !== null) return deny(400, "Tài liệu theo môn kế thừa lĩnh vực của môn học");
            try { libraryCategory = await require("../services/libraryCategory.service").categoryId(req.body.category_id); }
            catch (error) { if (error.statusCode) return deny(error.statusCode, error.message); throw error; }
        }
        const reviewStatus = student ? "PENDING" : "APPROVED";`);
  s=r(s,'uploaded_role, contribution_note, review_status, reviewed_by, reviewed_at\n             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, IF(? IS NULL, NULL, CURRENT_TIMESTAMP))','uploaded_role, contribution_note, review_status, reviewed_by, reviewed_at, category_id\n             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, IF(? IS NULL, NULL, CURRENT_TIMESTAMP), ?)');
  return r(s,'                reviewerId,\n                reviewerId\n            ]','                reviewerId,\n                reviewerId,\n                libraryCategory\n            ]');
});
edit("backend/src/controllers/subject.controller.js","DAY32 LIBRARY CATEGORY",(s,r)=>{
 s=r(s,'const pool = require("../config/database");','const pool = require("../config/database");\nconst { categoryId: resolveLibraryCategory } = require("../services/libraryCategory.service"); // DAY32 LIBRARY CATEGORY');
 s=r(s,'                updated_at\n            FROM subjects\n            ORDER BY subject_id ASC','                updated_at,\n                category_id\n            FROM subjects\n            ORDER BY subject_id ASC');
 s=r(s,'        // [04.5] Thêm môn học vào MySQL.','        const libraryCategory = await resolveLibraryCategory(req.body?.category_id);\n\n        // [04.5] Thêm môn học vào MySQL.');
 s=r(s,'                updated_at\n            )\n            VALUES (?, ?, ?, ?, NOW(), NOW())`','                updated_at, category_id\n            )\n            VALUES (?, ?, ?, ?, NOW(), NOW(), ?)`');
 s=r(s,'                description.trim(),\n                status\n            ]','                description.trim(),\n                status,\n                libraryCategory\n            ]');
 s=r(s,'        // [05.5] Không có trường nào để cập nhật.','        if (Object.hasOwn(body, "category_id")) {\n            updates.push("category_id = ?");\n            values.push(await resolveLibraryCategory(body.category_id));\n        }\n\n        // [05.5] Không có trường nào để cập nhật.');
 s=r(s,'        // [04.6] Xử lý mã môn bị trùng.','        if (error.statusCode) return res.status(error.statusCode).json({success:false,message:error.message});\n        // [04.6] Xử lý mã môn bị trùng.');
 // catch update riêng, giữ nguyên xử lý trùng mã cũ
 const i=s.indexOf('const updateSubject = async');const j=s.indexOf('    } catch (error) {',i);if(i<0||j<0)throw Error("Missing update catch");s=s.slice(0,j)+s.slice(j).replace('    } catch (error) {','    } catch (error) {\n        if (error.statusCode) return res.status(error.statusCode).json({success:false,message:error.message});');return s;
});
edit("frontend/src/pages/SubjectsPage.tsx","DAY32 LIBRARY CATEGORY",(s,r)=>{
 s=r(s,'import SubjectDocumentsWidget from "./SubjectDocumentsWidget";','import SubjectDocumentsWidget from "./SubjectDocumentsWidget";\nimport LibraryCategorySelect from "../components/LibraryCategorySelect";\nimport AdminLibraryCategories from "./AdminLibraryCategories"; // DAY32 LIBRARY CATEGORY\nimport "./DocumentsPage.css";');
 s=r(s,'interface Subject {\n  subject_id: number;','interface Subject {\n  category_id?: number | null;\n  subject_id: number;');
 s=r(s,'interface SubjectForm {\n  subject_code: string;','interface SubjectForm {\n  category_id: string;\n  subject_code: string;');
 s=r(s,'const EMPTY_FORM: SubjectForm = {\n','const EMPTY_FORM: SubjectForm = {\n  category_id: "",\n');
 s=r(s,'      subject_code: subject.subject_code,','      category_id: String(subject.category_id ?? ""),\n      subject_code: subject.subject_code,');
 s=r(s,'      subject_code: form.subject_code.trim(),','      category_id: form.category_id,\n      subject_code: form.subject_code.trim(),');
 s=r(s,'      {/* [05.2] THÔNG BÁO CHUNG */}','      {isAdmin && <AdminLibraryCategories token={token} />}\n\n      {/* [05.2] THÔNG BÁO CHUNG */}');
 return r(s,'              {/* Mô tả */}','              <div className="kd-subjects__field">\n                <label>Lĩnh vực thư viện</label>\n                <LibraryCategorySelect token={token} value={form.category_id} onChange={v=>updateForm("category_id",v)} disabled={isBusy}/>\n              </div>\n\n              {/* Mô tả */}');
});
edit("frontend/src/pages/StudentContributionsPanel.tsx","DAY32 LIBRARY CATEGORY",(s,r)=>{
 s=r(s,'import "./StudentContributionsPanel.css";','import "./StudentContributionsPanel.css";\nimport LibraryCategorySelect from "../components/LibraryCategorySelect"; // DAY32 LIBRARY CATEGORY');
 s=r(s,'    if (subject) body.append("subject_id", subject);','    if (subject) body.append("subject_id", subject);\n    else { const category = new FormData(event.currentTarget).get("category_id"); if (typeof category === "string" && category) body.append("category_id", category); }');
 s=r(s,'      <label>Loại tài liệu<select','      {!subject && <label>Lĩnh vực<LibraryCategorySelect token={token} disabled={busy}/></label>}\n      <label>Loại tài liệu<select');
 return r(s,'    if (!title.trim() || !file || !/\\.pdf$/i.test(file.name) || file.size <= 0 || file.size > MAX_SIZE) {\n      setError("Nhập tiêu đề và chọn PDF hợp lệ tối đa 200 MB."); return;\n    }','    if (!title.trim()) { setError("Vui lòng nhập tên tài liệu."); return; }\n    if (!file || !/\\.pdf$/i.test(file.name)) { setError("Thư viện chỉ nhận PDF. Hãy chuyển tài liệu Office sang PDF trước khi gửi."); return; }\n    if (file.size <= 0 || file.size > MAX_SIZE) { setError("PDF phải có dung lượng từ 1 byte đến 200 MB."); return; }');
});
edit("frontend/src/pages/DocumentsPage.tsx","DAY32 LIBRARY CATEGORY",(s,r)=>{
 s='import LibraryCategorySelect from "../components/LibraryCategorySelect"; // DAY32 LIBRARY CATEGORY\n'+s;
 s=r(s,'    if (teacher) {\n      body.append("subject_id", subjectId);\n    }','    if (teacher) {\n      body.append("subject_id", subjectId);\n    } else if (admin) {\n      const category = new FormData(event.currentTarget).get("category_id");\n      if (typeof category === "string" && category) body.append("category_id", category);\n    }');
 return r(s,'            <label className="kd-documents__field">\n              <span>Quyền xem *</span>','            {admin && <label className="kd-documents__field"><span>Lĩnh vực thư viện</span><LibraryCategorySelect token={token} disabled={busy}/></label>}\n            <label className="kd-documents__field">\n              <span>Quyền xem *</span>');
});
const backup=fs.mkdtempSync(path.join(os.tmpdir(),"kd-day32-library-"));
for(const [p,v] of planned){const dest=path.join(backup,path.relative(root,p));fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,v.original);}
try{for(const [p,v] of planned){fs.writeFileSync(p,v.result);console.log("PATCHED",path.relative(root,p));}}catch(e){for(const [p,v] of planned)fs.writeFileSync(p,v.original);throw e;}
console.log("Backup:",backup);console.log("DAY32 LIBRARY INTEGRATION COMPLETE");
