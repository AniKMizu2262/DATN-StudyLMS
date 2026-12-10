import { confirmAction } from "../components/confirmAction";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { apiRequest } from "../services/api";
import "./ClassPostsPanel.css";

type Doc = { document_id: number; title: string; document_type: string; file_size: number | string; visibility?: "PUBLIC" | "PRIVATE" };
type Post = { post_id: number; created_by: number; title: string; content: string | null; author_name: string; author_role: string; created_at: string; updated_at: string; comment_count: number; documents: Doc[] };
type Comment = { comment_id: number; user_id: number; content: string; author_name: string; author_role: string; created_at: string; updated_at: string };
type Result<T> = { success: boolean; data: T; next_cursor?: number | null; message?: string };
type Request = <T>(suffix: string, options?: RequestInit) => Promise<Result<T>>;
type Props = { token: string; classId: number; userId: number; manager: boolean; archived: boolean; onOpenPdf: (doc: Pick<Doc, "document_id" | "title">) => void; onAsk?: (documentId: number, classId: number) => void; onLibrary?: () => void };
const errorText = (error: unknown) => error instanceof Error ? error.message : "Không thể thực hiện thao tác.";
const dateText = (value: string) => { const d = new Date(value); return Number.isNaN(d.getTime()) ? value : d.toLocaleString("vi-VN"); };
const roleText = (role: string) => (({ ADMIN: "Quản trị viên", TEACHER: "Giảng viên", STUDENT: "Sinh viên" } as Record<string, string>)[role] || role);
const json = (method: string, data: unknown): RequestInit => ({ method, body: JSON.stringify(data) });

// Bình luận phân trang theo cursor. Chỉ tác giả được sửa nội dung.
function Comments({ post, request, userId, manager, archived, onCount }: { post: Post; request: Request; userId: number; manager: boolean; archived: boolean; onCount: (delta: number) => void }) {
  const base = `/${post.post_id}/comments`;
  const [rows, setRows] = useState<Comment[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    request<Comment[]>(base, { signal: controller.signal }).then(r => {
      if (!controller.signal.aborted) { setRows(r.data); setCursor(r.next_cursor ?? null); }
    }).catch(e => { if (!controller.signal.aborted) setError(errorText(e)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
    // request is scoped to the keyed classroom panel.
  }, [base, reload, request]);
  async function run(action: () => Promise<void>) {
    if (busy || loading) return;
    setBusy(true); setError("");
    try { await action(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  function send(event: FormEvent) {
    event.preventDefault();
    if (archived || !text.trim()) return;
    void run(async () => {
      await request<Comment>(base, json("POST", { content: text.trim() }));
      setText(""); onCount(1); setReload(v => v + 1);
    });
  }
  return <section className="kd-feed__comments">
    <div className="kd-feed__row"><strong>Trao đổi của lớp</strong><button type="button" className="kd-feed__quiet" disabled={busy || loading} onClick={() => setReload(v => v + 1)}>Làm mới</button></div>
    {error && <p role="alert" className="kd-feed__error">{error}</p>}
    {loading ? <p className="kd-feed__muted">Đang tải bình luận...</p> : !rows.length && <p className="kd-feed__muted">Chưa có bình luận.</p>}
    {rows.map(c => <article className="kd-feed__comment" key={c.comment_id}>
      <span className="kd-feed__avatar" aria-hidden="true">{c.author_name.slice(0, 2).toUpperCase()}</span>
      <div className="kd-feed__comment-body"><div className="kd-feed__meta"><strong>{c.author_name}</strong><span>{roleText(c.author_role)} · {dateText(c.created_at)}</span></div>
        {editing === c.comment_id && !archived ? <form onSubmit={e => { e.preventDefault(); if (!editText.trim()) return; void run(async () => { const r = await request<Comment>(`${base}/${c.comment_id}`, json("PATCH", { content: editText.trim() })); setRows(old => old.map(x => x.comment_id === c.comment_id ? r.data : x)); setEditing(null); }); }}>
          <textarea value={editText} onChange={e => setEditText(e.target.value)} maxLength={2000} required disabled={busy} aria-label="Sửa bình luận" />
          <div className="kd-feed__actions"><button type="button" onClick={() => setEditing(null)} disabled={busy}>Hủy</button><button className="kd-feed__primary" disabled={busy || !editText.trim()}>Lưu</button></div>
        </form> : <p className="kd-feed__body">{c.content}</p>}
        {!archived && <div className="kd-feed__actions">
          {Number(c.user_id) === userId && editing !== c.comment_id && <button type="button" disabled={busy} onClick={() => { setEditing(c.comment_id); setEditText(c.content); }}>Sửa</button>}
          {(manager || Number(c.user_id) === userId) && <button type="button" disabled={busy} onClick={async () => { if ((await confirmAction("Xóa bình luận này?", { title: "Xóa bình luận", confirmLabel: "Xóa bình luận", tone: "danger" }))) void run(async () => { await request(`${base}/${c.comment_id}`, { method: "DELETE" }); onCount(-1); setReload(v => v + 1); }); }}>Xóa</button>}
        </div>}
      </div>
    </article>)}
    {cursor !== null && <button type="button" disabled={busy || loading} onClick={() => void run(async () => { const r = await request<Comment[]>(`${base}?after=${cursor}`); setRows(old => [...old, ...r.data.filter(c => !old.some(x => x.comment_id === c.comment_id))]); setCursor(r.next_cursor ?? null); })}>Xem thêm bình luận</button>}
    {!archived && <form className="kd-feed__comment-form" onSubmit={send}><textarea aria-label="Bình luận" placeholder="Viết câu hỏi hoặc bình luận cho lớp..." value={text} onChange={e => setText(e.target.value)} maxLength={2000} rows={2} disabled={busy}/><button className="kd-feed__primary" disabled={busy || loading || !text.trim()}><span className="material-symbols-outlined" aria-hidden="true">send</span> Gửi</button></form>}
  </section>;
}

export default function ClassPostsPanel({ token, classId, userId, manager, archived, onOpenPdf, onAsk, onLibrary }: Props) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<number | "new" | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [uploadVisibility, setUploadVisibility] = useState<"PUBLIC" | "PRIVATE">("PRIVATE");
  const [selected, setSelected] = useState<number[]>([]);
  const [available, setAvailable] = useState<Doc[]>([]);
  const [availableError, setAvailableError] = useState("");
  const [availableLoading, setAvailableLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [openComments, setOpenComments] = useState<number[]>([]);
  const [uploadNotice, setUploadNotice] = useState("");
  const [pendingUploadIds, setPendingUploadIds] = useState<number[]>([]);
  const canWrite = manager && !archived;
  const request: Request = useCallback(async <T,>(suffix: string, options: RequestInit = {}) => {
    const r = await apiRequest<Result<T>>(`/classes/${classId}/posts${suffix}`, { ...options, token });
    if (!r.success) throw new Error(r.message || "Yêu cầu thất bại.");
    return r;
  }, [classId, token]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    request<Post[]>("", { signal: controller.signal }).then(r => { if (!controller.signal.aborted) { setPosts(r.data); setCursor(r.next_cursor ?? null); } }).catch(e => { if (!controller.signal.aborted) setError(errorText(e)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [request, reload]);
  useEffect(() => {
    if (editor === null || !canWrite) return;
    const controller = new AbortController();
    setAvailableLoading(true); setAvailableError("");
    request<Doc[]>("/available-documents", { signal: controller.signal }).then(r => { if (!controller.signal.aborted) setAvailable(r.data); }).catch(e => { if (!controller.signal.aborted) setAvailableError(errorText(e)); }).finally(() => { if (!controller.signal.aborted) setAvailableLoading(false); });
    return () => controller.abort();
  }, [editor, canWrite, request]);
  function start(post?: Post) { setEditor(post?.post_id ?? "new"); setTitle(post?.title ?? ""); setContent(post?.content ?? ""); setUploadVisibility("PRIVATE"); setSelected(post?.documents.map(d => d.document_id) ?? []); setSearch(""); setAvailable([]); setError(""); setUploadNotice(""); setPendingUploadIds([]); }
  async function run(action: () => Promise<void>) { if (busy || loading) return; setBusy(true); setError(""); try { await action(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); } }
  async function prepareDocument(id: number) {
    const result = await apiRequest<Result<{ status: string }>>(`/documents/${id}/process`, { token, method: "POST" });
    if (!result.success || result.data.status !== "READY") throw new Error("RAG chưa xử lý xong.");
    const list = await request<Doc[]>("/available-documents");
    setAvailable(list.data);
    if (!list.data.some(d => d.document_id === id)) throw new Error("Tài liệu đã xử lý nhưng không nằm trong kho lựa chọn hiện tại.");
    setSelected(old => old.includes(id) ? old : old.length < 10 ? [...old, id] : old);
    setPendingUploadIds(old => old.filter(v => v !== id));
    setUploadNotice(`PDF #${id} đã sẵn sàng và được chọn đính kèm.`);
  }
  function uploadPdf(file: File) {
    if (!canWrite || busy || loading || availableLoading || selected.length >= 10) return;
    if (!/\.pdf$/i.test(file.name) || file.size <= 0 || file.size > 200 * 1024 * 1024) {
      setError("Chọn PDF hợp lệ, tối đa 200 MB."); return;
    }
    void run(async () => {
      setUploadNotice("Đang tải PDF và xử lý RAG. Chưa đăng bài.");
      const body = new FormData();
      body.append("file", file); body.append("title", file.name.replace(/\.pdf$/i, "").trim().slice(0, 255) || "Tài liệu lớp học");
      body.append("class_id", String(classId)); body.append("visibility", uploadVisibility);
      body.append("document_type", "LECTURE"); body.append("source_type", "OFFICIAL");
      let id: number | null = null;
      try {
        const result = await apiRequest<Result<{document_id: number; review_status: string}>>("/documents/upload", { method: "POST", token, body });
        if (!result.success || result.data.review_status !== "APPROVED") throw new Error("Không xác nhận được tài liệu tự duyệt.");
        id = result.data.document_id; setPendingUploadIds(old => [...old, id!]);
        setUploadNotice(`PDF #${id} đã lưu, đang xử lý RAG...`);
        await prepareDocument(id);
      } catch (e) {
        setUploadNotice(id ? `PDF #${id} đã lưu vào kho. Xử lý chưa hoàn thành, có thể thử lại; chưa đính kèm vào bài.` : "Upload chưa hoàn tất.");
        throw e;
      }
    });
  }
  function save(e: FormEvent) {
    e.preventDefault(); if (!canWrite || editor === null || !title.trim() || availableLoading || availableError) return;
    const original = typeof editor === "number" ? posts.find(p => p.post_id === editor) : undefined;
    const sameDocuments = original && selected.length === original.documents.length && selected.every(id => original.documents.some(d => d.document_id === id));
    const body = { title: title.trim(), content: content.trim(), ...(!sameDocuments ? { document_ids: selected } : {}) };
    void run(async () => { await request<Post>(editor === "new" ? "" : `/${editor}`, json(editor === "new" ? "POST" : "PATCH", body)); setEditor(null); setReload(v => v + 1); });
  }
  return <section className="kd-feed">
    <div className="kd-feed__row"><div><h3>Bài đăng &amp; Học liệu</h3><p className="kd-feed__muted">Thông báo, tài liệu và trao đổi trong lớp.</p></div><button type="button" disabled={busy || loading} onClick={() => setReload(v => v + 1)}>Làm mới</button></div>
    {archived && <p className="kd-feed__muted">Lớp đã lưu trữ — chỉ có thể xem nội dung.</p>}
    {error && <p role="alert" className="kd-feed__error">{error}</p>}
    {canWrite && (editor === null ? <button type="button" className="kd-feed__compose" disabled={busy || loading} onClick={() => start()}><span className="material-symbols-outlined" aria-hidden="true">add_circle</span> Chia sẻ nội dung học tập với lớp...</button> : <form className="kd-feed__card kd-feed__editor" onSubmit={save}>
      <h3>{editor === "new" ? "Tạo bài đăng" : "Chỉnh sửa bài đăng"}</h3>
      <label>Tiêu đề<input value={title} onChange={e => setTitle(e.target.value)} maxLength={255} required disabled={busy}/></label>
      <label>Nội dung<textarea value={content} onChange={e => setContent(e.target.value)} maxLength={12000} rows={4} placeholder="Hướng dẫn học tập hoặc thông báo..." disabled={busy}/></label>
      <div className="kd-feed__row"><strong>Đính kèm học liệu ({selected.length}/10)</strong>{onLibrary && <button type="button" disabled={busy} onClick={onLibrary}>Quản lý kho PDF</button>}</div>
      <label className="kd-feed__new-pdf">Phạm vi chia sẻ PDF mới
        <select value={uploadVisibility} onChange={e => setUploadVisibility(e.target.value as "PUBLIC" | "PRIVATE")} disabled={busy}>
          <option value="PRIVATE">Chỉ chia sẻ trong lớp này</option>
          <option value="PUBLIC">Công khai toàn hệ thống</option>
        </select>
        <small className="kd-feed__muted">Chỉ trong lớp: sinh viên lớp này mới xem được sau khi bài đăng được lưu. Công khai: mọi sinh viên có thể tìm trong thư viện.</small>
      </label>
      <label className="kd-feed__new-pdf">Tải PDF mới vào kho và đính kèm
        <input type="file" accept=".pdf,application/pdf" disabled={busy || loading || availableLoading || selected.length >= 10} onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) uploadPdf(file); }}/>
      </label>
      {uploadNotice && <p role="status" className="kd-feed__muted">{uploadNotice}</p>}
      {pendingUploadIds.map(id => <div className="kd-feed__row" key={id}><span>PDF #{id} chưa đính kèm</span><button type="button" disabled={busy || selected.length >= 10} onClick={() => void run(async () => {
        const detail = await apiRequest<Result<{ status: string }>>(`/documents/${id}`, { token });
        if (detail.data.status === "READY") {
          const list = await request<Doc[]>("/available-documents"); setAvailable(list.data);
          if (!list.data.some(d => d.document_id === id)) throw new Error("PDF chưa đủ điều kiện đính kèm");
          setSelected(old => old.includes(id) ? old : [...old, id]); setPendingUploadIds(old => old.filter(v => v !== id)); setUploadNotice(`PDF #${id} đã được chọn.`);
        } else { await prepareDocument(id); }
      })}>Thử xử lý lại</button></div>)}
      {availableError && <p role="alert" className="kd-feed__error">{availableError}</p>}
      {availableLoading ? <p>Đang tải tài liệu...</p> : <><input aria-label="Tìm tài liệu" placeholder="Tìm tên hoặc ID tài liệu..." value={search} onChange={e => setSearch(e.target.value)} disabled={busy} />
      <div className="kd-feed__picker">{available.filter(d => selected.includes(d.document_id) || `${d.title} ${d.document_id}`.toLowerCase().includes(search.toLowerCase())).map(d => <label key={d.document_id} className="kd-feed__pick"><input type="checkbox" checked={selected.includes(d.document_id)} disabled={busy || (!selected.includes(d.document_id) && selected.length >= 10)} onChange={e => setSelected(old => e.target.checked ? [...old, d.document_id] : old.filter(id => id !== d.document_id))}/><span>{d.title} <small>· ID {d.document_id}{d.visibility === "PRIVATE" ? " · Chỉ lớp" : d.visibility === "PUBLIC" ? " · Công khai" : ""}</small></span></label>)}{!available.length && <p className="kd-feed__muted">Chưa có tài liệu đủ điều kiện. Có thể đăng thông báo chỉ bằng văn bản.</p>}</div></>}
      {selected.filter(id => !available.some(d => d.document_id === id)).map(id => <div key={id} className="kd-feed__row"><span>Tài liệu ID {id} không có trong danh sách chọn</span><button type="button" disabled={busy} onClick={() => setSelected(old => old.filter(x => x !== id))}>Bỏ</button></div>)}
      <div className="kd-feed__actions"><button type="button" disabled={busy} onClick={() => setEditor(null)}>Hủy</button><button className="kd-feed__primary" disabled={busy || loading || availableLoading || !!availableError || !title.trim()}>{editor === "new" ? "Đăng bài" : "Lưu thay đổi"}</button></div>
    </form>)}
    {loading ? <p className="kd-feed__muted">Đang tải bài đăng...</p> : !posts.length && !error && <p className="kd-feed__empty">Lớp chưa có bài đăng mới.</p>}
    {posts.map(post => <article className="kd-feed__card" key={post.post_id}>
      <div className="kd-feed__row"><div className="kd-feed__author"><span className="kd-feed__avatar" aria-hidden="true">{post.author_name.slice(0, 2).toUpperCase()}</span><div className="kd-feed__meta"><strong>{post.author_name}</strong><span>{roleText(post.author_role)} · {dateText(post.created_at)}</span></div></div>{canWrite && <div className="kd-feed__actions"><button type="button" disabled={busy || editor !== null} onClick={() => start(post)}>Sửa</button><button type="button" disabled={busy || editor !== null} onClick={async () => { if ((await confirmAction("Xóa bài đăng và các bình luận? PDF gốc vẫn được giữ lại.", { title: "Xóa bài đăng", confirmLabel: "Xóa bài đăng", tone: "danger" }))) void run(async () => { await request(`/${post.post_id}`, { method: "DELETE" }); setReload(v => v + 1); }); }}>Xóa</button></div>}</div>
      <h3>{post.title}</h3>{post.content && <p className="kd-feed__body">{post.content}</p>}
      {post.documents.map(d => <div className="kd-feed__attachment" key={d.document_id}><span className="material-symbols-outlined kd-feed__pdf" aria-hidden="true">picture_as_pdf</span><div className="kd-feed__doc"><strong>{d.title}</strong><small>PDF · {Math.round(Number(d.file_size) / 1024)} KB · {d.visibility === "PRIVATE" ? "Chỉ trong lớp" : "Công khai"}</small></div><button type="button" onClick={() => onOpenPdf(d)}>Đọc PDF</button>{onAsk && <button type="button" onClick={() => onAsk(d.document_id, classId)}>Hỏi AI</button>}</div>)}
      <button className="kd-feed__comment-toggle" type="button" aria-expanded={openComments.includes(post.post_id)} onClick={() => setOpenComments(old => old.includes(post.post_id) ? old.filter(id => id !== post.post_id) : [...old, post.post_id])}><span className="material-symbols-outlined" aria-hidden="true">chat_bubble_outline</span>{post.comment_count} bình luận · {openComments.includes(post.post_id) ? "Thu gọn" : "Xem / trao đổi"}</button>
      {openComments.includes(post.post_id) && <Comments post={post} request={request} userId={userId} manager={manager} archived={archived} onCount={delta => setPosts(old => old.map(p => p.post_id === post.post_id ? { ...p, comment_count: Math.max(0, p.comment_count + delta) } : p))}/>}
    </article>)}
    {cursor !== null && <button type="button" disabled={busy || loading} onClick={() => void run(async () => { const r = await request<Post[]>(`?before=${cursor}`); setPosts(old => [...old, ...r.data.filter(p => !old.some(x => x.post_id === p.post_id))]); setCursor(r.next_cursor ?? null); })}>Xem thêm bài đăng</button>}
  </section>;
}
