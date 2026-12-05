import { useMemo, useState } from "react";
import { apiRequest } from "../services/api";
import DocumentMetadataEditor from "../components/DocumentMetadataEditor";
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
type Filter = "ALL" | "READY" | "PENDING" | "PROCESS" | "FAILED" | "REJECTED";
type Props = {
  token: string;
  view: "active" | "trash";
  subjects: Subject[];
  documents: Material[];
  trashed: Material[];
  loading: boolean;
  loadError: string;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onRefresh: () => void;
  onProcess: (id: number) => void;
  onOpenPdf: (doc: Material) => void;
};

function reviewLabel(doc: Material) {
  if (doc.review_status === "REJECTED") return "Đã từ chối";
  if (doc.review_status === "PENDING") return "Chờ kiểm duyệt";
  const states: Record<string, string> = {
    READY: "RAG sẵn sàng", PENDING: "Chờ RAG", PROCESSING: "Đang xử lý RAG", FAILED: "RAG thất bại",
  };
  return doc.review_status === "APPROVED"
    ? `Đã duyệt · ${states[doc.status] || doc.status}`
    : `${doc.review_status} · ${doc.status}`;
}

// Kho học liệu và thùng rác dùng chung dữ liệu của trang Quản lý tài liệu.
export default function CourseMaterialsPage({
  token, view, subjects, documents, trashed, loading, loadError, busy,
  onBusyChange, onRefresh, onProcess, onOpenPdf,
}: Props) {
  const [subjectId, setSubjectId] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const trash = view === "trash";
  const source = trash ? trashed : documents;
  const subjectNames = useMemo(() => new Map(subjects.map(s => [s.subject_id, s.subject_name])), [subjects]);
  const visible = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("vi");
    return source.filter(doc => {
      if (subjectId && String(doc.subject_id) !== subjectId) return false;
      if (term && !doc.title.toLocaleLowerCase("vi").includes(term)) return false;
      if (trash || filter === "ALL") return true;
      if (filter === "PENDING" || filter === "REJECTED") return doc.review_status === filter;
      return doc.review_status === "APPROVED" && doc.status === (filter === "PROCESS" ? "PENDING" : filter);
    }).sort((a,b) => b.document_id - a.document_id);
  }, [source, subjectId, query, filter, trash]);

  async function mutate(doc: Material, restore: boolean) {
    if (busy || busyId !== null || (!restore && confirmDeleteId !== doc.document_id)) return;
    setBusyId(doc.document_id);
    onBusyChange(true);
    setError(""); setNotice("");
    try {
      const result = await apiRequest<{ success: boolean; message?: string }>(
        `/documents/${doc.document_id}${restore ? "/restore" : ""}`,
        { token, method: restore ? "PATCH" : "DELETE" },
      );
      if (!result.success) throw new Error(result.message || "Không thể cập nhật tài liệu.");
      setConfirmDeleteId(null);
      setNotice(restore ? `Đã khôi phục “${doc.title}”.` : `Đã chuyển “${doc.title}” vào thùng rác.`);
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
      <p className="kd-documents__hint">{trash ? "Khôi phục tài liệu đã xóa, giữ nguyên trạng thái kiểm duyệt." : "Tìm kiếm, đọc PDF, chỉnh sửa và xử lý học liệu theo môn phụ trách."}</p></div>
      <span className="kd-documents__count">{loading || loadError ? "—" : `${visible.length}/${source.length}`} tài liệu</span>
    </div>
    {notice && <p className="kd-documents__notice" role="status">{notice}</p>}
    {(loadError || error) && <p className="kd-documents__error" role="alert">{loadError || error}</p>}
    <div className="kd-teacher-docs__filters kd-documents__form">
      <label className="kd-documents__field"><span>Môn học</span><select value={subjectId} onChange={e => { setSubjectId(e.target.value); setConfirmDeleteId(null); }} disabled={busy}>
        <option value="">Tất cả môn phụ trách</option>
        {subjects.map(s => <option key={s.subject_id} value={s.subject_id}>{s.subject_code} · {s.subject_name}</option>)}
      </select></label>
      {!trash && <label className="kd-documents__field"><span>Trạng thái</span><select value={filter} onChange={e => {setFilter(e.target.value as Filter); setConfirmDeleteId(null);}} disabled={busy}>
        <option value="ALL">Tất cả trạng thái</option><option value="READY">RAG sẵn sàng</option><option value="PROCESS">Đã duyệt · Chờ RAG</option><option value="FAILED">RAG thất bại</option><option value="PENDING">Chờ kiểm duyệt</option><option value="REJECTED">Đã từ chối</option>
      </select></label>}
      <label className="kd-documents__field kd-teacher-docs__search"><span>Tìm tài liệu</span><input value={query} onChange={e => {setQuery(e.target.value); setConfirmDeleteId(null);}} placeholder="Nhập tên tài liệu..." /></label>
    </div>
    {loading && <p className="kd-documents__hint">Đang tải tài liệu...</p>}
    {!loading && !loadError && visible.length === 0 && <p className="kd-documents__empty">{trash ? "Không có tài liệu trong thùng rác phù hợp." : "Không có tài liệu phù hợp."}</p>}
    {!loading && !loadError && <div className="kd-teacher-docs__items">
      {visible.map(doc => <article className="kd-teacher-docs__item" key={doc.document_id}>
        <div className="kd-teacher-docs__item-top">
          <span className="material-symbols-outlined kd-teacher-docs__pdf-icon">picture_as_pdf</span>
          <div className="kd-teacher-docs__info">
            <strong>{doc.title}</strong>
            <small>{doc.subject_name || (doc.subject_id == null ? "Dùng chung" : subjectNames.get(doc.subject_id) || `Môn #${doc.subject_id}`)} · #{doc.document_id} · {doc.visibility === "PUBLIC" ? "Công khai" : "Theo môn"}</small>
            <span className="kd-documents__state">{reviewLabel(doc)}</span>
            {trash && doc.deleted_at && <small>Đã xóa: {new Date(doc.deleted_at).toLocaleString("vi-VN")}</small>}
            {!trash && doc.review_status === "REJECTED" && doc.rejection_reason && <small className="kd-teacher-docs__danger-text">Lý do: {doc.rejection_reason}</small>}
          </div>
          {trash ? <button type="button" className="kd-documents__primary" disabled={busy || busyId !== null} onClick={() => void mutate(doc, true)}>{busyId === doc.document_id ? "Đang khôi phục..." : "Khôi phục"}</button> : <button type="button" className="kd-documents__secondary" disabled={busy} onClick={() => onOpenPdf(doc)}>Xem PDF</button>}
        </div>
        {!trash && <>
          <div className="kd-teacher-docs__actions">
            <DocumentMetadataEditor token={token} documentId={doc.document_id} disabled={busy} onSaved={onRefresh} />
            <div className="kd-teacher-docs__end-actions">
              {doc.review_status === "APPROVED" && ["PENDING", "FAILED"].includes(doc.status) && <button type="button" className="kd-documents__secondary" disabled={busy} onClick={() => onProcess(doc.document_id)}>Xử lý RAG</button>}
              <button type="button" className="kd-teacher-docs__delete" disabled={busy} onClick={() => setConfirmDeleteId(doc.document_id)}><span className="material-symbols-outlined">delete_outline</span> Xóa tài liệu</button>
            </div>
          </div>
          {confirmDeleteId === doc.document_id && <div className="kd-teacher-docs__confirm" role="alert">
            <p>Chuyển <strong>{doc.title}</strong> vào thùng rác? File PDF và dữ liệu RAG vẫn được giữ để có thể khôi phục.</p>
            <button type="button" className="kd-documents__secondary" disabled={busy} onClick={() => setConfirmDeleteId(null)}>Hủy</button>{" "}
            <button type="button" className="kd-teacher-docs__delete" disabled={busy} onClick={() => void mutate(doc, false)}>{busyId === doc.document_id ? "Đang xóa..." : "Xác nhận xóa"}</button>
          </div>}
        </>}
      </article>)}
    </div>}
  </div>;
}
