import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiRequest } from "../services/api";
import "./StudentContributionsPanel.css";
import LibraryCategorySelect from "../components/LibraryCategorySelect"; // DAY32 LIBRARY CATEGORY

type Subject = { subject_id: number; subject_code: string; subject_name: string; status: string };
type Contribution = { document_id: number; title: string; subject_name: string | null; review_status: string; status: string; visibility: string; rejection_reason: string | null; contribution_note: string | null; created_at: string };
type Response<T> = { success: boolean; data: T; message?: string };
const MAX_SIZE = 200 * 1024 * 1024;
const errorMessage = (error: unknown) => error instanceof Error ? error.message : "Không thể thực hiện yêu cầu.";
const state = (d: Contribution) => d.review_status === "REJECTED" ? "Đã từ chối" : d.review_status === "PENDING" ? "Chờ kiểm duyệt" : d.visibility === "PRIVATE" ? d.status === "READY" ? "Đã duyệt · Phạm vi lớp" : "Đã duyệt · Chờ xử lý RAG" : d.status === "READY" ? "Đã duyệt · Có trong thư viện" : d.status === "FAILED" ? "Đã duyệt · Xử lý lỗi" : "Đã duyệt · Chờ xử lý RAG";

export default function StudentContributionsPanel({ token, onReady }: { token: string; onReady: (id: number, title: string) => void }) {
  const [rows, setRows] = useState<Contribution[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [kind, setKind] = useState("REFERENCE");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    Promise.all([
      apiRequest<Response<Contribution[]>>("/documents/my-contributions", { token, signal: controller.signal }),
      apiRequest<Response<Subject[]>>("/subjects", { token, signal: controller.signal }),
    ]).then(([contributions, list]) => {
      if (controller.signal.aborted) return;
      if (!contributions.success || !list.success) throw new Error("Không thể tải dữ liệu đóng góp.");
      setRows(contributions.data); setSubjects(list.data);
    }).catch(e => { if (!controller.signal.aborted) setError(errorMessage(e)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, reload]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || loading) return;
    setError(""); setNotice("");
    if (!title.trim()) { setError("Vui lòng nhập tên tài liệu."); return; }
    if (!file || !/\.pdf$/i.test(file.name)) { setError("Thư viện chỉ nhận PDF. Hãy chuyển tài liệu Office sang PDF trước khi gửi."); return; }
    if (file.size <= 0 || file.size > MAX_SIZE) { setError("PDF phải có dung lượng từ 1 byte đến 200 MB."); return; }
    const body = new FormData();
    body.append("title", title.trim()); body.append("file", file);
    if (subject) body.append("subject_id", subject);
    else { const category = new FormData(event.currentTarget).get("category_id"); if (typeof category === "string" && category) body.append("category_id", category); }
    body.append("document_type", kind); body.append("source_type", "SUPPLEMENTARY");
    body.append("visibility", "PRIVATE"); body.append("contribution_note", note.trim());
    setBusy(true);
    try {
      const response = await apiRequest<Response<{ document_id: number; review_status: string }>>("/documents/upload", { method: "POST", token, body });
      if (!response.success || response.data.review_status !== "PENDING") throw new Error("Không xác nhận được trạng thái đóng góp.");
      setTitle(""); setSubject(""); setKind("REFERENCE"); setNote(""); setFile(null);
      if (input.current) input.current.value = "";
      setShowForm(false); setNotice("Đã gửi đóng góp. Giảng viên phụ trách sẽ quyết định tài liệu được công khai toàn hệ thống hay chỉ chia sẻ trong lớp sau khi kiểm duyệt.");
      setReload(v => v + 1);
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  return <div className="kd-documents__panel kd-contributions">
    <div className="kd-documents__panel-heading"><div><h3>Đóng góp của tôi</h3><p className="kd-documents__hint">Gửi PDF để giảng viên kiểm duyệt và quyết định phạm vi chia sẻ.</p></div><div className="kd-contributions__actions"><button type="button" className="kd-documents__secondary" disabled={busy || loading} onClick={() => setReload(v => v + 1)}>Làm mới</button><button type="button" className="kd-documents__primary" disabled={busy || loading} onClick={() => setShowForm(v => !v)}>{showForm ? "Ẩn biểu mẫu" : "+ Đóng góp tài liệu"}</button></div></div>
    {error && <p role="alert" className="kd-documents__error">{error}</p>}
    {notice && <p role="status" className="kd-documents__notice">{notice}</p>}
    {showForm && <form className="kd-contributions__form" onSubmit={send}>
      <label>Tên tài liệu *<input required maxLength={255} value={title} onChange={e => setTitle(e.target.value)} disabled={busy}/></label>
      <label>Môn học<select value={subject} onChange={e => setSubject(e.target.value)} disabled={busy}><option value="">Tài liệu dùng chung (ADMIN duyệt)</option>{subjects.map(s => <option key={s.subject_id} value={s.subject_id}>{s.subject_code} — {s.subject_name}</option>)}</select></label>
      {!subject && <label>Lĩnh vực<LibraryCategorySelect token={token} disabled={busy}/></label>}
      <label>Loại tài liệu<select value={kind} onChange={e => setKind(e.target.value)} disabled={busy}><option value="REFERENCE">Tài liệu tham khảo</option><option value="LECTURE">Bài giảng</option><option value="QUESTION_BANK">Ngân hàng câu hỏi</option><option value="EXAM">Đề thi</option><option value="OTHER">Khác</option></select></label>
      <label>Giới thiệu và nguồn tài liệu<textarea value={note} onChange={e => setNote(e.target.value)} maxLength={2000} rows={3} disabled={busy} placeholder="Nội dung, tác giả, nguồn và quyền chia sẻ..."/></label>
      <label>File PDF (tối đa 200 MB) *<input ref={input} type="file" accept=".pdf,application/pdf" required onChange={e => setFile(e.target.files?.[0] || null)} disabled={busy}/></label>
      <p className="kd-documents__hint">Chỉ gửi tài liệu bạn được phép chia sẻ. Giảng viên phụ trách môn hoặc ADMIN đối với tài liệu dùng chung sẽ kiểm duyệt và chọn công khai toàn hệ thống hoặc chỉ chia sẻ trong lớp.</p>
      <div className="kd-contributions__actions"><button type="button" className="kd-documents__secondary" disabled={busy} onClick={() => setShowForm(false)}>Hủy</button><button className="kd-documents__primary" disabled={busy || !file || !title.trim()}>{busy ? "Đang gửi..." : "Gửi đóng góp"}</button></div>
    </form>}
    {loading ? <p>Đang tải đóng góp...</p> : rows.length === 0 && <p className="kd-documents__hint">Bạn chưa đóng góp tài liệu nào.</p>}
    <div className="kd-contributions__list">{rows.map(d => <article className="kd-contributions__item" key={d.document_id}>
      <div><strong>{d.title}</strong><p>{d.subject_name || "Dùng chung"} · {new Date(d.created_at).toLocaleDateString("vi-VN")}</p><span className={`kd-contributions__state kd-contributions__state--${d.review_status.toLowerCase()}`}>{state(d)}</span>{d.rejection_reason && <p role="note">Lý do: {d.rejection_reason}</p>}</div>
      {d.review_status === "APPROVED" && d.status === "READY" && d.visibility === "PUBLIC" && <button type="button" className="kd-documents__secondary" onClick={() => onReady(d.document_id, d.title)}>Tìm trong thư viện</button>}
    </article>)}</div>
  </div>;
}
