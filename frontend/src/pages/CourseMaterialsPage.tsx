import { useMemo, useState } from "react";
import { apiRequest } from "../services/api";
import DocumentMetadataEditor from "../components/DocumentMetadataEditor";
import { confirmAction } from "../components/confirmAction";
import "./TeacherDocuments.css";

type Subject = { subject_id: number; subject_code: string; subject_name: string };
type Material = {
  document_id: number;
  subject_id: number | null;
  subject_name?: string | null;
  title: string;
  visibility?: string;
  status: string;
  review_status: string;
  rejection_reason?: string | null;
  deleted_at?: string | null;
};
type Filter = "ALL" | "APPROVED" | "REJECTED";
type Props = {
  token: string;
  view: "active" | "trash";
  admin?: boolean; // DAY32 STAFF LIBRARY
  subjects: Subject[];
  documents: Material[];
  trashed: Material[];
  loading: boolean;
  loadError: string;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onRefresh: () => void;
  onProcess: (id: number) => void;
  processingId: number | null;
  onOpenPdf: (doc: Material) => void;
};

function reviewLabel(doc: Material) {
  if (doc.review_status === "APPROVED") return "Đã duyệt";
  if (doc.review_status === "REJECTED") return "Đã từ chối";
  return "Chờ kiểm duyệt";
}

function processingHint(doc: Material) {
  if (doc.review_status !== "APPROVED" || doc.status === "READY") return null;
  if (doc.status === "FAILED") return "Chưa thể hỏi AI · xử lý lại tài liệu";
  if (doc.status === "PROCESSING") return "Đang chuẩn bị dữ liệu cho AI";
  return "Chưa sẵn sàng hỏi AI";
}

// Kho học liệu và thùng rác dùng chung dữ liệu của trang Quản lý tài liệu.
export default function CourseMaterialsPage({
  token, view, subjects, documents, trashed, loading, loadError, busy, admin = false,
  onBusyChange, onRefresh, onProcess, onOpenPdf, processingId,
}: Props) {
  const [subjectId, setSubjectId] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const trash = view === "trash";
  const source = useMemo(() => trash ? trashed : documents.filter(
    doc => doc.review_status === "APPROVED" || doc.review_status === "REJECTED"
  ), [trash, trashed, documents]);
  const subjectNames = useMemo(() => new Map(subjects.map(s => [s.subject_id, s.subject_name])), [subjects]);
  const visible = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("vi");
    return source.filter(doc => {
      if (subjectId && String(doc.subject_id) !== subjectId) return false;
      if (term && !doc.title.toLocaleLowerCase("vi").includes(term)) return false;
      if (trash || filter === "ALL") return true;
      return doc.review_status === filter;
    }).sort((a,b) => b.document_id - a.document_id);
  }, [source, subjectId, query, filter, trash]);

  async function mutate(doc: Material, restore: boolean) {
    if (busy || busyId !== null) return;
    const permanent = doc.review_status === "REJECTED";
    if (!restore && !(await confirmAction(
      permanent
        ? `Xóa vĩnh viễn “${doc.title}”? PDF, dữ liệu AI và lịch sử đóng góp của tài liệu sẽ bị xóa, không thể khôi phục.`
        : `Chuyển “${doc.title}” vào thùng rác? File PDF và dữ liệu RAG vẫn được giữ để có thể khôi phục.`,
      { title: permanent ? "Xóa vĩnh viễn" : "Xóa tài liệu", confirmLabel: permanent ? "Xóa vĩnh viễn" : "Chuyển vào thùng rác", tone: "danger" },
    ))) return;
    setBusyId(doc.document_id);
    onBusyChange(true);
    setError(""); setNotice("");
    try {
      const result = await apiRequest<{ success: boolean; message?: string; data?: { deletion_mode?: string; cleanup_warning?: string | null } }>(
        `/documents/${doc.document_id}${restore ? "/restore" : ""}`,
        { token, method: restore ? "PATCH" : "DELETE" },
      );
      if (!result.success) throw new Error(result.message || "Không thể cập nhật tài liệu.");
      setNotice(restore ? `Đã khôi phục “${doc.title}”.` : result.data?.deletion_mode === "PERMANENT" ? `Đã xóa vĩnh viễn “${doc.title}”.` : `Đã chuyển “${doc.title}” vào thùng rác.`);
      if (result.data?.cleanup_warning) setError(result.data.cleanup_warning);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể cập nhật tài liệu.");
    } finally {
      setBusyId(null);
      onBusyChange(false);
    }
  }

  return <div className="kd-documents__panel kd-teacher-docs__library">
    <div className="kd-documents__panel-heading">
      <div><h3><span className="material-symbols-outlined">{trash ? "delete_outline" : "folder_open"}</span>{trash ? "Thùng rác" : "Kho học liệu"}</h3>
      <p className="kd-documents__hint">{trash ? "Khôi phục học liệu đã duyệt. Tài liệu từng bị từ chối chỉ có thể xóa vĩnh viễn." : admin ? "Quản lý tài liệu dùng chung và tài liệu do ADMIN đăng trong lớp." : "Tìm kiếm và quản lý tài liệu đã kiểm duyệt theo môn phụ trách."}</p></div>
      <span className="kd-documents__count">{loading || loadError ? "—" : `${visible.length}/${source.length}`} tài liệu</span>
    </div>
    {notice && <p className="kd-documents__notice" role="status">{notice}</p>}
    {(loadError || error) && <p className="kd-documents__error" role="alert">{loadError || error}</p>}
    <div className="kd-teacher-docs__filters kd-documents__form">
      <label className="kd-documents__field kd-teacher-docs__search">
        <span>Tìm tài liệu</span>
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Nhập tên tài liệu..." />
      </label>
      {!admin && <label className="kd-documents__field"><span>Môn học</span><select value={subjectId} onChange={e => setSubjectId(e.target.value)} disabled={busy}>
        <option value="">Tất cả môn phụ trách</option>
        {subjects.map(s => <option key={s.subject_id} value={s.subject_id}>{s.subject_code} · {s.subject_name}</option>)}
      </select></label>}
      {!trash && <label className="kd-documents__field"><span>Trạng thái</span><select value={filter} onChange={e => setFilter(e.target.value as Filter)} disabled={busy}>
        <option value="ALL">Tất cả trạng thái</option>
        <option value="APPROVED">Đã duyệt</option>
        <option value="REJECTED">Đã từ chối</option>
      </select></label>}
    </div>
    {loading && <p className="kd-documents__hint">Đang tải tài liệu...</p>}
    {!loading && !loadError && visible.length === 0 && <p className="kd-documents__empty">{trash ? "Không có tài liệu trong thùng rác phù hợp." : "Không có tài liệu phù hợp."}</p>}
    {!loading && !loadError && <div className="kd-teacher-docs__items">
      {visible.map(doc => {
        const isProcessing = processingId === doc.document_id;
        const hint = isProcessing ? "Đang xử lý dữ liệu AI..." : processingHint(doc);
        return <article className="kd-teacher-docs__item" key={doc.document_id}>
          <div className="kd-teacher-docs__item-top">
            <div className="kd-teacher-docs__file-icon" aria-hidden="true"><span className="material-symbols-outlined">picture_as_pdf</span></div>
            <div className="kd-teacher-docs__info">
              <strong>{doc.title}</strong>
              <small>{doc.subject_name || (doc.subject_id == null ? "Dùng chung" : subjectNames.get(doc.subject_id) || `Môn #${doc.subject_id}`)} · #{doc.document_id} · {doc.visibility === "PUBLIC" ? "Công khai" : "Chỉ chia sẻ trong lớp"}</small>
              <div className="kd-teacher-docs__status-row">
                <span className={`kd-teacher-docs__status kd-teacher-docs__status--${doc.review_status.toLowerCase()}`}>{reviewLabel(doc)}</span>
                {!trash && hint && <small className={`kd-teacher-docs__processing${doc.status === "FAILED" ? " kd-teacher-docs__danger-text" : ""}`}>{hint}</small>}
              </div>
              {trash && doc.deleted_at && <small>Đã xóa: {new Date(doc.deleted_at).toLocaleString("vi-VN")}</small>}
              {!trash && doc.review_status === "REJECTED" && doc.rejection_reason && <small className="kd-teacher-docs__danger-text">Lý do: {doc.rejection_reason}</small>}
            </div>
          </div>
          <div className="kd-teacher-docs__actions">
            {trash ? (doc.review_status === "REJECTED" ?
              <button type="button" className="kd-teacher-docs__delete" disabled={busy || busyId !== null} onClick={() => void mutate(doc, false)}><span className="material-symbols-outlined">delete_forever</span> {busyId === doc.document_id ? "Đang xóa..." : "Xóa vĩnh viễn"}</button> :
              <button type="button" className="kd-documents__primary" disabled={busy || busyId !== null} onClick={() => void mutate(doc, true)}>{busyId === doc.document_id ? "Đang khôi phục..." : "Khôi phục"}</button>) : <>
              <button type="button" className="kd-documents__secondary" disabled={busy} onClick={() => onOpenPdf(doc)}><span className="material-symbols-outlined">visibility</span> Xem PDF</button>
              <DocumentMetadataEditor token={token} documentId={doc.document_id} disabled={busy} onSaved={onRefresh} />
              {doc.review_status === "APPROVED" && ["PENDING", "FAILED", "PROCESSING"].includes(doc.status) && <button type="button" className="kd-documents__secondary" disabled={busy} onClick={() => onProcess(doc.document_id)}><span className={`material-symbols-outlined${isProcessing ? " kd-rag-retry-spin" : ""}`} aria-hidden="true">refresh</span> {isProcessing ? "Đang xử lý..." : "Xử lý lại AI"}</button>}
              <button type="button" className="kd-teacher-docs__delete" disabled={busy} onClick={() => void mutate(doc, false)}><span className="material-symbols-outlined">delete_outline</span> {doc.review_status === "REJECTED" ? "Xóa vĩnh viễn" : "Xóa"}</button>
            </>}
          </div>
        </article>;
      })}
    </div>}
  </div>;
}
