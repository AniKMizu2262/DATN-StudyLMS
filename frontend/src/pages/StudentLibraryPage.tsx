import { useEffect, useMemo, useState } from "react";
import { apiRequest, apiUrl } from "../services/api";
import PdfAnnotationReader from "../components/PdfAnnotationReader";
import StudentContributionsPanel from "./StudentContributionsPanel";
import DocumentsPage from "./DocumentsPage";
import AdminLibraryCategories from "./AdminLibraryCategories"; // DAY32_ADMIN_LIBRARY_CATEGORIES
import LibraryShareDialog from "./LibraryShareDialog";
import type { LibraryCategory } from "../components/LibraryCategorySelect";
import "./DocumentsPage.css";
import "./StudentLibrary.css";
type LibraryDocument = {document_id:number;subject_id:number|null;subject_code:string|null;subject_name:string|null;title:string;visibility:string;uploaded_role?:string|null;file_size?:number|null;created_at?:string|null;category_id:number|null;document_type:string};
type ClassItem={class_id:number;class_name:string;subject_name:string;status:string};
type Link={class_id:number;document_id:number;shared_at:string};
type LibraryData={categories:LibraryCategory[];classes:ClassItem[];links:Link[];documents:LibraryDocument[];managed_subject_ids?:number[]};
type ApiResponse<T>={success:boolean;data:T;message?:string};
type Tab = "class"|"library"|"contributions"|"managed"|"common"|"review";
type Props={token:string;role:string;onOpenAssistant:(id:number|null)=>void;onManageDocuments?:()=>void;initialTab?:"common"|"review"};
const EMPTY:LibraryData={categories:[],classes:[],links:[],documents:[]};
const sourceName=(role?:string|null)=>role==="STUDENT"?"Sinh viên đóng góp":role==="TEACHER"?"Giảng viên đăng":role==="ADMIN"?"Quản trị viên đăng":"Học liệu hiện có";
const kindName:Record<string,string>={LECTURE:"Bài giảng",REFERENCE:"Tham khảo",QUESTION_BANK:"Ngân hàng câu hỏi",EXAM:"Đề thi",OTHER:"Khác"};
const icons=["computer","monitoring","translate","engineering","science","local_library"];
function formatSize(value?: number | null): string {
  const bytes = Number(value);

  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "PDF";
  }

  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatDate(value?: string | null): string {
  if (!value) return "—";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("vi-VN");
}

export default function StudentLibraryPage({token,role,onOpenAssistant,onManageDocuments,initialTab}:Props){
  const student=role==="STUDENT", teacher=role==="TEACHER", admin=role==="ADMIN";
  const allowed=student||teacher||admin;
  const tabs:ReadonlyArray<readonly [Tab,string]>=student?[["library","Tài liệu công khai"],["contributions","Đóng góp của tôi"]]:teacher?[["library","Khám phá thư viện"],["managed","Học liệu phụ trách"]]:[["library","Khám phá thư viện"],["common","Tài liệu quản lý"],["review","Kiểm duyệt"]];
  const [data,setData]=useState<LibraryData>(EMPTY);
  const [tab,setTab]=useState<Tab>(student?"library":admin&&initialTab?initialTab:"library");
  const [sharing,setSharing]=useState<LibraryDocument|null>(null);
  const [adminBusy,setAdminBusy]=useState(false);
  const [loading,setLoading]=useState(true),[reloadKey,setReloadKey]=useState(0),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [query,setQuery]=useState(""),[category,setCategory]=useState("ALL"),[subjectId,setSubjectId]=useState("ALL"),[source,setSource]=useState("ALL"),[kind,setKind]=useState("ALL"),[sort,setSort]=useState("NEWEST"),[classId,setClassId]=useState("ALL");
  const [busyDownloadId,setBusyDownloadId]=useState<number|null>(null),[readerDocument,setReaderDocument]=useState<LibraryDocument|null>(null);
  useEffect(()=>{if(!allowed)return;const c=new AbortController();setLoading(true);setError("");apiRequest<ApiResponse<LibraryData>>(student?"/documents/library/student":"/documents/library/staff",{token,signal:c.signal}).then(r=>{if(!r.success||!r.data)throw new Error(r.message||"Không tải được thư viện.");if(!c.signal.aborted)setData(r.data);}).catch(e=>{if(!c.signal.aborted){setError(e instanceof Error?e.message:"Không tải được thư viện");setData(EMPTY);}}).finally(()=>{if(!c.signal.aborted)setLoading(false);});return()=>c.abort();},[token,role,allowed,student,reloadKey]);
  const categoryKey=(d:LibraryDocument)=>String(d.category_id??"NONE");
  const subjectKey=(d:LibraryDocument)=>String(d.subject_id??"COMMON");
  const categoryName=(id:number|null)=>data.categories.find(c=>c.category_id===id)?.name||"Chưa phân loại";
  const classLinks=useMemo(()=>data.links.filter(l=>classId==="ALL"||String(l.class_id)===classId),[data.links,classId]);
  const classDocs=useMemo(()=>new Set(classLinks.map(l=>l.document_id)),[classLinks]);
  const latestShared=useMemo(()=>{const map=new Map<number,number>();for(const l of classLinks)map.set(l.document_id,Math.max(map.get(l.document_id)||0,new Date(l.shared_at).getTime()||0));return map;},[classLinks]);
  const accessibleIds=useMemo(()=>new Set(data.documents.map(d=>d.document_id)),[data.documents]);
  const classCounts=useMemo(()=>{const map=new Map<number,number>();for(const l of data.links)if(accessibleIds.has(l.document_id))map.set(l.class_id,(map.get(l.class_id)||0)+1);return map;},[data.links,accessibleIds]);
  const catalogDocs=useMemo(()=>tab==="managed" ? data.documents.filter(d=>d.subject_id!==null && (data.managed_subject_ids||[]).includes(Number(d.subject_id))) : data.documents.filter(d=>d.visibility==="PUBLIC"),[data,tab]);
  const categoryCounts=useMemo(()=>{const map=new Map<number|null,number>();for(const d of catalogDocs)map.set(d.category_id,(map.get(d.category_id)||0)+1);return map;},[catalogDocs]);
  const baseDocs=tab==="class"?catalogDocs.filter(d=>classDocs.has(d.document_id)):catalogDocs.filter(d=>category==="ALL"||categoryKey(d)===category);
  const subjects=Array.from(new Map(baseDocs.map(d=>[subjectKey(d),d.subject_name||"Tài liệu dùng chung"])).entries());
  const filtered=baseDocs.filter(d=>(subjectId==="ALL"||subjectKey(d)===subjectId)&&(source==="ALL"||(d.uploaded_role||"LEGACY")===source)&&(kind==="ALL"||d.document_type===kind)&&[d.title,d.subject_name,d.subject_code,categoryName(d.category_id)].join(" ").toLocaleLowerCase("vi").includes(query.trim().toLocaleLowerCase("vi"))).sort((a,b)=>sort==="NAME"?a.title.localeCompare(b.title,"vi"):tab==="class"?(latestShared.get(b.document_id)||0)-(latestShared.get(a.document_id)||0)||b.document_id-a.document_id:(new Date(b.created_at||0).getTime()||0)-(new Date(a.created_at||0).getTime()||0)||b.document_id-a.document_id);
  function switchTab(next:Tab){if(adminBusy)return;setTab(next);setQuery("");setCategory("ALL");setClassId("ALL");setSubjectId("ALL");setSource("ALL");setKind("ALL");setNotice("");if(next!=="contributions")setReloadKey(v=>v+1);}
  const downloadPdf = async (doc: LibraryDocument) => {
    if (busyDownloadId !== null) return;

    setBusyDownloadId(doc.document_id);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        apiUrl(`/documents/${doc.document_id}/download`),
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (!response.ok) {
        const body: unknown = await response
          .json()
          .catch(() => null);

        let message =
          `Không tải được PDF (HTTP ${response.status}).`;

        if (
          body &&
          typeof body === "object" &&
          "message" in body &&
          typeof body.message === "string"
        ) {
          message = body.message;
        }

        throw new Error(message);
      }

      const blob = await response.blob();

      const url = URL.createObjectURL(
        new Blob([blob], {
          type: "application/pdf",
        })
      );

      const link = document.createElement("a");

      link.href = url;
      link.download =
        `Kdocument-${doc.document_id}.pdf`;

      document.body.appendChild(link);
      link.click();
      link.remove();

      window.setTimeout(
        () => URL.revokeObjectURL(url),
        120000
      );

      setNotice(
        `Đã yêu cầu tải “${doc.title}”.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải tài liệu."
      );
    } finally {
      setBusyDownloadId(null);
    }
  };

  if(!allowed)return <p>Bạn không có quyền truy cập thư viện.</p>;
  return <section className="kd-documents kd-library">
    <div className="kd-documents__header"><div><div className="kd-documents__eyebrow">KDOCUMENT DIGITAL LIBRARY</div><h2>Thư viện tài liệu</h2><p>{student?"Tra cứu học liệu được công khai cho toàn hệ thống.":teacher?"Khám phá và khai thác học liệu phục vụ giảng dạy.":"Khám phá kho tri thức và quản lý tài liệu thuộc quyền quản trị."}</p></div><div className="kd-library-inline">{teacher&&onManageDocuments&&<button type="button" className="kd-documents__primary" onClick={onManageDocuments}>Quản lý tài liệu</button>}{!(admin&&(tab==="common"||tab==="review"))&&<button className="kd-documents__secondary" disabled={loading||adminBusy} onClick={()=>setReloadKey(v=>v+1)}>Làm mới</button>}</div></div>
    <nav className="kd-library-tabs" aria-label="Khu vực thư viện">{tabs.map(([id,label])=><button key={id} type="button" aria-pressed={tab===id} disabled={adminBusy} className={tab===id?"kd-documents__primary":"kd-documents__secondary"} onClick={()=>switchTab(id)}>{label}</button>)}</nav>
    {admin&&tab==="library"&&<AdminLibraryCategories token={token} onChanged={()=>{setCategory("ALL");setSubjectId("ALL");setReloadKey(v=>v+1);}}/>}
    {error&&<p role="alert" className="kd-documents__error">{error}</p>}{notice&&<p role="status" className="kd-documents__notice">{notice}</p>}
    {admin&&(tab==="common"||tab==="review")?<div className="kd-library-embedded"><DocumentsPage key={tab} token={token} role={role} mode={tab==="review"?"review":"documents"} embedded onEmbeddedBusyChange={setAdminBusy}/></div>:tab==="contributions"&&student?<StudentContributionsPanel token={token} onReady={(_id,title)=>{switchTab("library");setQuery(title);}}/>:<>
    {tab==="class"?<section><div className="kd-library-line"><div><h3>Lớp học của bạn</h3><p className="kd-documents__hint">Học liệu được chia sẻ trong các lớp bạn tham gia.</p></div><button type="button" className="kd-documents__secondary" aria-pressed={classId==="ALL"} onClick={()=>{setClassId("ALL");setSubjectId("ALL");}}>Tất cả lớp</button></div><div className="kd-library-class-grid">{data.classes.map((c,i)=><button type="button" aria-pressed={classId===String(c.class_id)} className="kd-library-class" key={c.class_id} onClick={()=>{setClassId(String(c.class_id));setSubjectId("ALL");}}><span className={`kd-library-class-head kd-library-color-${i%3}`}><span className="material-symbols-outlined">school</span><strong>{c.class_name}</strong><small>{c.subject_name}</small></span><span className="kd-library-class-foot">{classCounts.get(c.class_id)||0} tài liệu · {c.status==="ARCHIVED"?"Đã lưu trữ":"Đang mở"}<span className="material-symbols-outlined">arrow_forward</span></span></button>)}</div>{!loading&&!data.classes.length&&<p className="kd-documents__hint">Bạn chưa tham gia lớp nào. Vẫn có thể khám phá thư viện chung.</p>}</section>:<section><div className="kd-library-banner"><h3>{tab==="managed"?"Học liệu môn phụ trách":"Tài liệu công khai"}</h3><p>{tab==="managed"?"Tài liệu đã duyệt, sẵn sàng hỏi AI thuộc các môn bạn phụ trách.":"Tìm tài liệu theo lĩnh vực, môn học và nguồn đóng góp."}</p><input type="search" aria-label="Tìm toàn thư viện" placeholder="Bạn đang tìm tài liệu gì?" value={query} onChange={e=>{setQuery(e.target.value);setCategory("ALL");setSubjectId("ALL");}}/></div><div className="kd-library-line"><h3>Khám phá theo lĩnh vực</h3><button type="button" className="kd-documents__secondary" aria-pressed={category==="ALL"} onClick={()=>{setCategory("ALL");setSubjectId("ALL");}}>Tất cả lĩnh vực</button></div><div className="kd-library-category-grid">{[...data.categories,{category_id:null,name:"Chưa phân loại"}].map((c,i)=><button type="button" key={c.category_id??"NONE"} aria-pressed={category===String(c.category_id??"NONE")} className="kd-library-category" onClick={()=>{setCategory(String(c.category_id??"NONE"));setSubjectId("ALL");}}><span className="material-symbols-outlined">{icons[i%icons.length]}</span><strong>{c.name}</strong><small>{categoryCounts.get(c.category_id)||0} tài liệu</small></button>)}</div>{category!=="ALL"&&<div className="kd-library-subjects"><strong>{categoryName(category==="NONE"?null:Number(category))} / Môn học</strong><button className="kd-documents__secondary" onClick={()=>setSubjectId("ALL")}>Tất cả môn</button>{subjects.map(([id,name])=><button key={id} className={subjectId===id?"kd-documents__primary":"kd-documents__secondary"} onClick={()=>setSubjectId(id)}>{name}</button>)}</div>}</section>}
    <div className="kd-documents__panel"><div className="kd-library-line"><div><h3>{tab==="class"?"Học liệu được chia sẻ":tab==="managed"?"Học liệu phụ trách":"Tài liệu thư viện"}</h3><p className="kd-documents__hint">{tab==="class"?"Gồm tài liệu trong bài đăng và học liệu đã gắn vào lớp.":tab==="managed"?"Bao gồm học liệu công khai và riêng tư thuộc các môn phụ trách.":"Chỉ gồm học liệu công khai toàn hệ thống, đã duyệt và sẵn sàng."}</p></div><span className="kd-documents__count">{filtered.length} tài liệu</span></div><div className="kd-library-filters"><label>Tìm tài liệu<input type="search" placeholder="Tên, môn học..." value={query} onChange={e=>setQuery(e.target.value)}/></label><label>Môn học<select value={subjectId} onChange={e=>setSubjectId(e.target.value)}><option value="ALL">Tất cả môn</option>{subjects.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label><label>Nguồn<select value={source} onChange={e=>setSource(e.target.value)}><option value="ALL">Tất cả nguồn</option>{["TEACHER","STUDENT","ADMIN","LEGACY"].map(r=><option key={r} value={r}>{sourceName(r)}</option>)}</select></label><label>Loại<select value={kind} onChange={e=>setKind(e.target.value)}><option value="ALL">Tất cả loại</option>{Object.entries(kindName).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>Sắp xếp<select value={sort} onChange={e=>setSort(e.target.value)}><option value="NEWEST">Mới nhất</option><option value="NAME">A–Z</option></select></label></div>
    {loading?<p>Đang tải học liệu...</p>:!filtered.length?<p className="kd-documents__empty">Chưa có tài liệu phù hợp.</p>:<div className="kd-library-doc-grid">{filtered.map((d,i)=><article className="kd-library-doc" key={d.document_id}>{tab==="library"&&<div className={`kd-library-cover kd-library-color-${i%3}`}><span className="material-symbols-outlined">picture_as_pdf</span><small>{kindName[d.document_type]||"PDF"}</small></div>}<div className="kd-library-doc-body"><strong>{d.title}</strong><small className="kd-library-source">{sourceName(d.uploaded_role)}</small><small>{d.subject_name||"Tài liệu dùng chung"} · {categoryName(d.category_id)}</small>{tab==="class"&&<small>Chia sẻ trong: {data.classes.filter(c=>classLinks.some(l=>l.class_id===c.class_id&&l.document_id===d.document_id)).map(c=>c.class_name).join(", ")}</small>}<small>{formatSize(d.file_size)} · {formatDate(d.created_at)}{tab==="managed"?` · ${d.visibility==="PUBLIC"?"Công khai":"Chỉ trong lớp được chia sẻ"}`:""}</small><div className="kd-library-inline kd-library-doc-actions"><button className="kd-documents__secondary" onClick={()=>setReaderDocument(d)}>Đọc PDF</button><button className="kd-documents__secondary" disabled={busyDownloadId!==null} onClick={()=>void downloadPdf(d)}>{busyDownloadId===d.document_id?"Đang tải...":"Tải xuống"}</button><button className="kd-documents__primary" onClick={()=>onOpenAssistant(d.document_id)}>Hỏi AI</button>{(teacher||admin)&&d.subject_id!==null&&<button type="button" className="kd-documents__secondary kd-library-share" onClick={()=>setSharing(d)}><span className="material-symbols-outlined" aria-hidden="true">post_add</span> Sử dụng trong lớp học</button>}</div></div></article>)}</div>}</div></>}
    {sharing&&<LibraryShareDialog token={token} document={sharing} onClose={()=>setSharing(null)} onPosted={name=>{setSharing(null);setNotice(`Đã đăng học liệu vào lớp “${name}”.`);}}/>}
    {readerDocument&&<PdfAnnotationReader token={token} documentId={readerDocument.document_id} title={readerDocument.title} onClose={()=>setReaderDocument(null)}/>}
  </section>;
}
