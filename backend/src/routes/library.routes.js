"use strict";
const router = require("express").Router();
const pool = require("../config/database");
const {parseId, categoryId, problem} = require("../services/libraryCategory.service");
const guard = role => (req,res,next) => req.user?.role === role ? next() : res.status(403).json({success:false,message:"Không có quyền truy cập."});
const wrap = fn => async (req,res) => {
  try { await fn(req,res); }
  catch (e) {
    if (e.code === "ER_DUP_ENTRY") return res.status(409).json({success:false,message:"Tên danh mục đã tồn tại."});
    if (e.code === "ER_ROW_IS_REFERENCED_2") return res.status(409).json({success:false,message:"Danh mục đang được sử dụng; hãy chuyển các môn và tài liệu sang danh mục khác trước."});
    if (e.code === "ER_NO_REFERENCED_ROW_2") return res.status(409).json({success:false,message:"Danh mục không còn tồn tại. Hãy làm mới."});
    if (!e.statusCode) console.error("[LIBRARY]",e);
    return res.status(e.statusCode || 500).json({success:false,message:e.statusCode ? e.message : "Không thể xử lý thư viện."});
  }
};
const ok = (res,data) => res.json({success:true,data});
const eligible = "d.deleted_at IS NULL AND d.visibility = 'PUBLIC' AND d.status = 'READY' AND d.review_status = 'APPROVED'";
const catalog = async () => (await pool.query("SELECT category_id, name FROM document_categories ORDER BY name, category_id"))[0];
router.get("/categories", wrap(async(req,res)=>ok(res,await catalog())));
router.get("/student",guard("STUDENT"),wrap(async(req,res)=>{
  const id = parseId(req.user.userId);
  // Đọc membership từ JWT; không nhận student_id hoặc class_id từ client.
  const [classes] = await pool.query(`SELECT c.class_id,c.class_name,c.subject_id,c.status,s.subject_name,s.subject_code
    FROM class_enrollments ce JOIN classes c ON c.class_id=ce.class_id JOIN subjects s ON s.subject_id=c.subject_id
    WHERE ce.student_id=? ORDER BY c.class_name,c.class_id`,[id]);
  const [links] = await pool.query(`SELECT class_id, document_id, MAX(shared_at) AS shared_at FROM (
    SELECT c.class_id,d.document_id,cm.added_at AS shared_at FROM class_enrollments ce
    JOIN classes c ON c.class_id=ce.class_id JOIN class_materials cm ON cm.class_id=c.class_id
    JOIN documents d ON d.document_id=cm.document_id AND d.subject_id=c.subject_id
    WHERE ce.student_id=? AND ${eligible}
    UNION ALL
    SELECT c.class_id,d.document_id,p.created_at AS shared_at FROM class_enrollments ce
    JOIN classes c ON c.class_id=ce.class_id JOIN class_posts p ON p.class_id=c.class_id
    JOIN class_post_documents pd ON pd.post_id=p.post_id JOIN documents d ON d.document_id=pd.document_id AND d.subject_id=c.subject_id
    WHERE ce.student_id=? AND ${eligible}
  ) AS shared GROUP BY class_id, document_id ORDER BY shared_at DESC,document_id DESC`,[id,id]);
  const [documents] = await pool.query(`SELECT d.document_id,d.subject_id,s.subject_code,s.subject_name,d.title,d.visibility,d.uploaded_role,
    d.file_type,d.file_size,d.created_at,d.document_type,
    CASE WHEN d.subject_id IS NULL THEN d.category_id ELSE s.category_id END AS category_id
    FROM documents d LEFT JOIN subjects s ON s.subject_id=d.subject_id WHERE ${eligible}
    ORDER BY d.created_at DESC,d.document_id DESC`);
  ok(res,{categories:await catalog(),classes,links,documents});
}));
// Khám phá chung dành cho giảng viên và quản trị viên. Không mở rộng quyền ghi.
router.get("/staff", (req,res,next) => ["TEACHER","ADMIN"].includes(req.user?.role) ? next() : res.status(403).json({success:false,message:"Không có quyền truy cập."}), wrap(async(req,res)=>{
  const id = parseId(req.user.userId);
  const teacher = req.user.role === "TEACHER";
  const [assigned] = teacher ? await pool.query("SELECT subject_id FROM subject_teachers WHERE teacher_id=?",[id]) : [[]];
  // Tài liệu riêng của giảng viên chỉ xuất hiện trong tab học liệu phụ trách.
  // ADMIN khám phá tài liệu công khai; quản lý tài liệu riêng qua API /managed hiện có.
  const access = teacher ? "(d.visibility = 'PUBLIC' OR EXISTS (SELECT 1 FROM subject_teachers st WHERE st.subject_id=d.subject_id AND st.teacher_id=?))" : "d.visibility = 'PUBLIC'";
  const [documents] = await pool.query(`SELECT d.document_id,d.subject_id,s.subject_code,s.subject_name,d.title,d.visibility,d.uploaded_role,
    d.file_type,d.file_size,d.created_at,d.document_type,
    CASE WHEN d.subject_id IS NULL THEN d.category_id ELSE s.category_id END AS category_id
    FROM documents d LEFT JOIN subjects s ON s.subject_id=d.subject_id
    WHERE d.deleted_at IS NULL AND d.status = 'READY' AND d.review_status = 'APPROVED' AND ${access}
    ORDER BY d.created_at DESC,d.document_id DESC`,teacher?[id]:[]);
  ok(res,{categories:await catalog(),classes:[],links:[],documents,managed_subject_ids:assigned.map(row=>Number(row.subject_id))});
}));
router.get("/admin/common",guard("ADMIN"),wrap(async(req,res)=>{
  const [rows]=await pool.query("SELECT document_id,title,category_id,review_status FROM documents WHERE subject_id IS NULL AND deleted_at IS NULL ORDER BY title,document_id");
  ok(res,rows);
}));
function nameOf(req) {const name=typeof req.body?.name==="string"?req.body.name.trim():"";if(!name||name.length>120)throw problem(400,"Tên danh mục phải từ 1 đến 120 ký tự.");return name;}
router.post("/categories",guard("ADMIN"),wrap(async(req,res)=>{
  const [r]=await pool.query("INSERT INTO document_categories(name) VALUES (?)",[nameOf(req)]);res.status(201).json({success:true,data:{category_id:r.insertId}});
}));
router.patch("/categories/:id",guard("ADMIN"),wrap(async(req,res)=>{
  const [r]=await pool.query("UPDATE document_categories SET name=? WHERE category_id=?",[nameOf(req),parseId(req.params.id)]);if(!r.affectedRows)throw problem(404,"Không tìm thấy danh mục.");ok(res,null);
}));
router.delete("/categories/:id",guard("ADMIN"),wrap(async(req,res)=>{
  const [r]=await pool.query("DELETE FROM document_categories WHERE category_id=?",[parseId(req.params.id)]);if(!r.affectedRows)throw problem(404,"Không tìm thấy danh mục.");ok(res,null);
}));
router.patch("/admin/common/:id",guard("ADMIN"),wrap(async(req,res)=>{
  if (!Object.hasOwn(req.body||{},"category_id")) throw problem(400,"Thiếu danh mục.");
  const category=await categoryId(req.body.category_id);
  const [r]=await pool.query("UPDATE documents SET category_id=? WHERE document_id=? AND subject_id IS NULL AND deleted_at IS NULL",[category,parseId(req.params.id)]);
  if(!r.affectedRows)throw problem(404,"Không tìm thấy tài liệu dùng chung.");ok(res,null);
}));
module.exports=router;
