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
  const [pendingFiles, setPendingFiles] = useState<Array<{ key: string; file: File; documentId?: number; ready?: boolean }>>([]);
  const [available, setAvailable] = useState<Doc[]>([]);
  const [availableError, setAvailableError] = useState("");
  const [availableLoading, setAvailableLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [openComments, setOpenComments] = useState<number[]>([]);
  const [uploadNotice, setUploadNotice] = useState("");
  const canWrite = manager && !archived;

  const request: Request = useCallback(async <T,>(suffix: string, options: RequestInit = {}) => {
    const r = await apiRequest<Result<T>>(`/classes/${classId}/posts${suffix}`, { ...options, token });
    if (!r.success) throw new Error(r.message || "Yêu cầu thất bại.");
    return r;
  }, [classId, token]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    request<Post[]>("", { signal: controller.signal })
      .then(r => { if (!controller.signal.aborted) { setPosts(r.data); setCursor(r.next_cursor ?? null); } })
      .catch(e => { if (!controller.signal.aborted) setError(errorText(e)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [request, reload]);

  useEffect(() => {
    if (editor === null || !canWrite) return;
    const controller = new AbortController();
    setAvailableLoading(true);
    setAvailableError("");
    request<Doc[]>("/available-documents", { signal: controller.signal })
      .then(r => { if (!controller.signal.aborted) setAvailable(r.data); })
      .catch(e => { if (!controller.signal.aborted) setAvailableError(errorText(e)); })
      .finally(() => { if (!controller.signal.aborted) setAvailableLoading(false); });
    return () => controller.abort();
  }, [editor, canWrite, request]);

  function start(post?: Post) {
    setEditor(post?.post_id ?? "new");
    setTitle(post?.title ?? "");
    setContent(post?.content ?? "");
    setUploadVisibility("PRIVATE");
    setSelected(post?.documents.map(d => d.document_id) ?? []);
    setPendingFiles([]);
    setSearch("");
    setAvailable([]);
    setLibraryOpen(false);
    setError("");
    setUploadNotice("");
  }

  async function run(action: () => Promise<void>) {
    if (busy || loading) return;
    setBusy(true);
    setError("");
    try { await action(); }
    catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }

  function queueFiles(fileList: FileList | null) {
    if (!fileList || !canWrite || busy) return;
    const incoming = Array.from(fileList);
    const capacity = Math.max(0, 10 - selected.length - pendingFiles.length);
    const accepted: Array<{ key: string; file: File }> = [];
    const issues: string[] = [];
    for (const file of incoming) {
      if (!/\.pdf$/i.test(file.name) || file.size <= 0 || file.size > 200 * 1024 * 1024) {
        issues.push(`${file.name}: chỉ nhận PDF tối đa 200 MB.`);
        continue;
      }
      if (accepted.length >= capacity) {
        issues.push(`${file.name}: tối đa 10 học liệu mỗi bài đăng.`);
        continue;
      }
      const duplicate = pendingFiles.some(item => item.file.name === file.name && item.file.size === file.size && item.file.lastModified === file.lastModified)
        || accepted.some(item => item.file.name === file.name && item.file.size === file.size && item.file.lastModified === file.lastModified);
      if (duplicate) {
        issues.push(`${file.name}: tệp đã được thêm.`);
        continue;
      }
      accepted.push({ key: `${Date.now()}-${accepted.length}-${file.name}`, file });
    }
    if (accepted.length) setPendingFiles(old => [...old, ...accepted]);
    setError(issues.join(" "));
  }

  function findDocument(documentId: number): Doc | undefined {
    return available.find(d => d.document_id === documentId)
      ?? posts.flatMap(post => post.documents).find(d => d.document_id === documentId);
  }

  async function uploadAndProcessPending(): Promise<number[]> {
    const readyIds: number[] = [];
    for (let index = 0; index < pendingFiles.length; index += 1) {
      const item = pendingFiles[index];
      let documentId = item.documentId;

      if (!documentId) {
        setUploadNotice(`Đang tải PDF ${index + 1}/${pendingFiles.length}: ${item.file.name}`);
        const body = new FormData();
        body.append("file", item.file);
        body.append("title", item.file.name.replace(/\.pdf$/i, "").trim().slice(0, 255) || "Tài liệu lớp học");
        body.append("class_id", String(classId));
        body.append("visibility", uploadVisibility);
        body.append("document_type", "LECTURE");
        body.append("source_type", "OFFICIAL");
        const result = await apiRequest<Result<{ document_id: number; review_status: string }>>("/documents/upload", { method: "POST", token, body });
        if (!result.success || result.data.review_status !== "APPROVED") throw new Error(`Không thể lưu PDF ${item.file.name} vào kho.`);
        documentId = result.data.document_id;
        setPendingFiles(old => old.map(file => file.key === item.key ? { ...file, documentId } : file));
      }

      if (!item.ready) {
        setUploadNotice(`Đang xử lý RAG ${index + 1}/${pendingFiles.length}: ${item.file.name}`);
        const processed = await apiRequest<Result<{ status: string }>>(`/documents/${documentId}/process`, { token, method: "POST" });
        if (!processed.success || processed.data.status !== "READY") {
          throw new Error(`PDF ${item.file.name} đã lưu vào kho nhưng RAG chưa sẵn sàng. Bấm đăng lại để thử tiếp.`);
        }
        setPendingFiles(old => old.map(file => file.key === item.key ? { ...file, documentId, ready: true } : file));
      }
      readyIds.push(documentId);
    }
    return readyIds;
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (!canWrite || editor === null || !title.trim() || availableLoading) return;
    const original = typeof editor === "number" ? posts.find(post => post.post_id === editor) : undefined;
    void run(async () => {
      const uploadedIds = await uploadAndProcessPending();
      const documentIds = [...selected, ...uploadedIds];
      const sameDocuments = original
        && documentIds.length === original.documents.length
        && documentIds.every(id => original.documents.some(doc => doc.document_id === id));
      const body = {
        title: title.trim(),
        content: content.trim(),
        ...(!sameDocuments ? { document_ids: documentIds } : {})
      };
      setUploadNotice("Đang lưu bài đăng và chia sẻ học liệu vào lớp...");
      await request<Post>(editor === "new" ? "" : `/${editor}`, json(editor === "new" ? "POST" : "PATCH", body));
      setEditor(null);
      setPendingFiles([]);
      setReload(value => value + 1);
    });
  }

  async function cancelEditor() {
    const uploaded = pendingFiles.some(file => file.documentId !== undefined);
    if (uploaded && !(await confirmAction(
      "Một số PDF đã được lưu vào kho tài liệu. Nếu hủy bài đăng, các PDF này vẫn nằm trong kho nhưng chưa được chia sẻ vào lớp.",
      { title: "Hủy bài đăng?", confirmLabel: "Hủy bài đăng", tone: "danger" }
    ))) return;
    setEditor(null);
    setLibraryOpen(false);
  }

  const remainingSlots = Math.max(0, 10 - selected.length - pendingFiles.length);

  return <section className="kd-feed">
    <div className="kd-feed__row">
      <div><h3>Bài đăng &amp; Học liệu</h3><p className="kd-feed__muted">Thông báo, tài liệu và trao đổi trong lớp.</p></div>
      <button type="button" disabled={busy || loading} onClick={() => setReload(value => value + 1)}>Làm mới</button>
    </div>
    {archived && <p className="kd-feed__muted">Lớp đã lưu trữ — chỉ có thể xem nội dung.</p>}
    {error && <p role="alert" className="kd-feed__error">{error}</p>}

    {canWrite && (editor === null
      ? <button type="button" className="kd-feed__compose" disabled={busy || loading} onClick={() => start()}>
          <span className="material-symbols-outlined" aria-hidden="true">edit_square</span>
          <span><strong>Chia sẻ với lớp học</strong><small>Đăng thông báo, hướng dẫn hoặc học liệu mới...</small></span>
          <span className="material-symbols-outlined kd-feed__compose-arrow" aria-hidden="true">arrow_forward</span>
        </button>
      : <form className="kd-feed__card kd-feed__editor" onSubmit={save}>
          <div className="kd-feed__editor-heading">
            <div><span className="kd-feed__eyebrow">LỚP HỌC · BẢNG TIN</span><h3>{editor === "new" ? "Tạo bài đăng" : "Chỉnh sửa bài đăng"}</h3></div>
            <button type="button" className="kd-feed__icon-button" aria-label="Đóng trình soạn" disabled={busy} onClick={() => void cancelEditor()}><span className="material-symbols-outlined">close</span></button>
          </div>

          <label className="kd-feed__field">Tiêu đề
            <input value={title} onChange={event => setTitle(event.target.value)} maxLength={255} required disabled={busy} placeholder="Ví dụ: Tài liệu tuần 3 – Cấu trúc dữ liệu" />
          </label>
          <label className="kd-feed__field">Nội dung
            <textarea value={content} onChange={event => setContent(event.target.value)} maxLength={12000} rows={4} placeholder="Viết thông báo, hướng dẫn học tập hoặc nội dung cần trao đổi với lớp..." disabled={busy} />
          </label>

          <div className="kd-feed__attachment-panel">
            <div className="kd-feed__attachment-heading">
              <div><strong>Học liệu đính kèm</strong><small>{selected.length + pendingFiles.length}/10 tệp · Có thể chọn từ kho hoặc tải PDF mới</small></div>
              {onLibrary && <button type="button" className="kd-feed__text-button" disabled={busy} onClick={async () => {
                if (pendingFiles.length && !(await confirmAction(
                  "Rời trình soạn sẽ bỏ các tệp đang chờ đính kèm. PDF đã tải lên trước đó vẫn được giữ trong kho.",
                  { title: "Mở kho tài liệu?", confirmLabel: "Tiếp tục", tone: "primary" }
                ))) return;
                onLibrary();
              }}>Quản lý kho PDF</button>}
            </div>
            <div className="kd-feed__attachment-tools">
              <button type="button" disabled={busy || availableLoading || remainingSlots === 0} onClick={() => setLibraryOpen(true)}>
                <span className="material-symbols-outlined">folder_open</span> Chọn từ kho PDF
              </button>
              <label className={`kd-feed__tool-upload${busy || remainingSlots === 0 ? " is-disabled" : ""}`}>
                <span className="material-symbols-outlined">upload_file</span> Tải PDF mới
                <input type="file" accept=".pdf,application/pdf" multiple disabled={busy || remainingSlots === 0} onChange={event => { queueFiles(event.target.files); event.target.value = ""; }} />
              </label>
              <span className="kd-feed__tool-note">PDF tối đa 200 MB/tệp</span>
            </div>

            {(selected.length > 0 || pendingFiles.length > 0) ? <div className="kd-feed__selected-list">
              {selected.map(id => {
                const doc = findDocument(id);
                return <div className="kd-feed__selected-item" key={`doc-${id}`}>
                  <span className="material-symbols-outlined kd-feed__pdf">picture_as_pdf</span>
                  <div className="kd-feed__selected-info"><strong>{doc?.title ?? `Tài liệu #${id}`}</strong><small>{doc?.visibility === "PRIVATE" ? "Chỉ lớp được chia sẻ" : "Công khai toàn hệ thống"} · Đã có trong kho</small></div>
                  <button type="button" className="kd-feed__remove" aria-label={`Bỏ tài liệu ${doc?.title ?? id}`} disabled={busy} onClick={() => setSelected(old => old.filter(value => value !== id))}><span className="material-symbols-outlined">close</span></button>
                </div>;
              })}
              {pendingFiles.map(item => <div className="kd-feed__selected-item" key={item.key}>
                <span className="material-symbols-outlined kd-feed__pdf">picture_as_pdf</span>
                <div className="kd-feed__selected-info"><strong>{item.file.name}</strong><small>{(item.file.size / (1024 * 1024)).toFixed(1)} MB · {item.ready ? "Đã xử lý RAG" : item.documentId ? "Đã lưu kho · chờ xử lý RAG" : "Sẵn sàng tải lên khi đăng bài"}</small></div>
                <span className={`kd-feed__file-status${item.ready ? " is-ready" : ""}`}>{item.ready ? "Sẵn sàng" : item.documentId ? "Đã lưu" : "Chờ đăng"}</span>
                <button type="button" className="kd-feed__remove" aria-label={`Bỏ tệp ${item.file.name}`} disabled={busy} onClick={async () => {
                  if (item.documentId && !(await confirmAction(
                    `PDF ${item.file.name} đã được lưu vào kho. Bỏ khỏi bài đăng sẽ không xóa bản PDF trong kho.`,
                    { title: "Bỏ học liệu?", confirmLabel: "Bỏ khỏi bài đăng", tone: "danger" }
                  ))) return;
                  setPendingFiles(old => old.filter(file => file.key !== item.key));
                }}><span className="material-symbols-outlined">close</span></button>
              </div>)}
            </div> : <div className="kd-feed__attachment-empty"><span className="material-symbols-outlined">attach_file</span><span>Chưa có học liệu đính kèm. Có thể đăng bài chỉ bằng văn bản.</span></div>}

            {pendingFiles.length > 0 && <div className="kd-feed__visibility">
              <div><strong>Phạm vi chia sẻ cho PDF mới</strong><small>Mặc định chỉ chia sẻ trong lớp này.</small></div>
              <div className="kd-feed__visibility-options">
                <label className={uploadVisibility === "PRIVATE" ? "is-selected" : ""}>
                  <input type="radio" name={`visibility-${classId}`} value="PRIVATE" checked={uploadVisibility === "PRIVATE"} disabled={busy || pendingFiles.some(file => file.documentId !== undefined)} onChange={() => setUploadVisibility("PRIVATE")} />
                  <span className="material-symbols-outlined">lock</span><span><strong>Chỉ lớp này</strong><small>Chỉ thành viên lớp được chia sẻ mới xem được.</small></span>
                </label>
                <label className={uploadVisibility === "PUBLIC" ? "is-selected" : ""}>
                  <input type="radio" name={`visibility-${classId}`} value="PUBLIC" checked={uploadVisibility === "PUBLIC"} disabled={busy || pendingFiles.some(file => file.documentId !== undefined)} onChange={() => setUploadVisibility("PUBLIC")} />
                  <span className="material-symbols-outlined">public</span><span><strong>Thư viện chung</strong><small>Mọi sinh viên có thể tìm thấy tài liệu.</small></span>
                </label>
              </div>
              {pendingFiles.some(file => file.documentId !== undefined) && <small className="kd-feed__visibility-note">Phạm vi đã được áp dụng cho PDF đã tải lên và không thể đổi trong lượt này.</small>}
            </div>}
          </div>

          {uploadNotice && <p role="status" className="kd-feed__progress"><span className="material-symbols-outlined">sync</span>{uploadNotice}</p>}
          {availableError && <p role="alert" className="kd-feed__error">{availableError}</p>}
          <div className="kd-feed__editor-footer">
            <span className="kd-feed__muted">PDF mới chỉ được tải lên khi bấm đăng bài.</span>
            <div className="kd-feed__actions"><button type="button" disabled={busy} onClick={() => void cancelEditor()}>Hủy</button><button className="kd-feed__primary" disabled={busy || loading || availableLoading || !title.trim()}>{busy ? "Đang xử lý..." : editor === "new" ? "Đăng bài" : "Lưu thay đổi"}</button></div>
          </div>

          {libraryOpen && <div className="kd-feed__modal-backdrop">
            <section className="kd-feed__library-modal" role="dialog" aria-modal="true" aria-labelledby="kd-feed-library-title">
              <div className="kd-feed__modal-heading"><div><h3 id="kd-feed-library-title">Chọn học liệu từ kho</h3><p>Chọn tối đa {remainingSlots} tài liệu để đính kèm vào bài đăng.</p></div><button type="button" className="kd-feed__icon-button" aria-label="Đóng" onClick={() => setLibraryOpen(false)}><span className="material-symbols-outlined">close</span></button></div>
              <input className="kd-feed__library-search" aria-label="Tìm học liệu" placeholder="Tìm theo tên tài liệu hoặc mã ID..." value={search} onChange={event => setSearch(event.target.value)} />
              {availableLoading ? <p className="kd-feed__muted">Đang tải kho học liệu...</p> : availableError ? <p className="kd-feed__error">{availableError}</p> : <div className="kd-feed__library-list">
                {available.filter(doc => `${doc.title} ${doc.document_id}`.toLowerCase().includes(search.toLowerCase())).map(doc => <label className="kd-feed__library-item" key={doc.document_id}>
                  <input type="checkbox" checked={selected.includes(doc.document_id)} disabled={!selected.includes(doc.document_id) && remainingSlots === 0} onChange={event => setSelected(old => event.target.checked ? [...old, doc.document_id] : old.filter(id => id !== doc.document_id))} />
                  <span className="material-symbols-outlined kd-feed__pdf">picture_as_pdf</span><span className="kd-feed__selected-info"><strong>{doc.title}</strong><small>PDF · ID {doc.document_id} · {doc.visibility === "PRIVATE" ? "Riêng tư" : "Công khai"}</small></span>
                </label>)}
                {!available.length && <p className="kd-feed__muted">Kho chưa có PDF đủ điều kiện để chia sẻ vào lớp này.</p>}
                {!!available.length && !available.some(doc => `${doc.title} ${doc.document_id}`.toLowerCase().includes(search.toLowerCase())) && <p className="kd-feed__muted">Không tìm thấy tài liệu phù hợp.</p>}
              </div>}
              <div className="kd-feed__modal-footer"><span>{selected.length}/10 tài liệu đã chọn</span><button type="button" className="kd-feed__primary" onClick={() => setLibraryOpen(false)}>Hoàn tất</button></div>
            </section>
          </div>}
        </form>)}

    {loading ? <p className="kd-feed__muted">Đang tải bài đăng...</p> : !posts.length && !error && <p className="kd-feed__empty">Lớp chưa có bài đăng mới.</p>}
    {posts.map(post => <article className="kd-feed__card" key={post.post_id}>
      <div className="kd-feed__row"><div className="kd-feed__author"><span className="kd-feed__avatar" aria-hidden="true">{post.author_name.slice(0, 2).toUpperCase()}</span><div className="kd-feed__meta"><strong>{post.author_name}</strong><span>{roleText(post.author_role)} · {dateText(post.created_at)}</span></div></div>{canWrite && <div className="kd-feed__actions"><button type="button" disabled={busy || editor !== null} onClick={() => start(post)}>Sửa</button><button type="button" disabled={busy || editor !== null} onClick={async () => { if ((await confirmAction("Xóa bài đăng và các bình luận? PDF gốc vẫn được giữ lại.", { title: "Xóa bài đăng", confirmLabel: "Xóa bài đăng", tone: "danger" }))) void run(async () => { await request(`/${post.post_id}`, { method: "DELETE" }); setReload(value => value + 1); }); }}>Xóa</button></div>}</div>
      <h3>{post.title}</h3>{post.content && <p className="kd-feed__body">{post.content}</p>}
      {post.documents.map(doc => <div className="kd-feed__attachment" key={doc.document_id}><span className="material-symbols-outlined kd-feed__pdf" aria-hidden="true">picture_as_pdf</span><div className="kd-feed__doc"><strong>{doc.title}</strong><small>PDF · {Math.round(Number(doc.file_size) / 1024)} KB · {doc.visibility === "PRIVATE" ? "Chỉ trong lớp" : "Công khai"}</small></div><button type="button" onClick={() => onOpenPdf(doc)}>Đọc PDF</button>{onAsk && <button type="button" onClick={() => onAsk(doc.document_id, classId)}>Hỏi AI</button>}</div>)}
      <button className="kd-feed__comment-toggle" type="button" aria-expanded={openComments.includes(post.post_id)} onClick={() => setOpenComments(old => old.includes(post.post_id) ? old.filter(id => id !== post.post_id) : [...old, post.post_id])}><span className="material-symbols-outlined" aria-hidden="true">chat_bubble_outline</span>{post.comment_count} bình luận · {openComments.includes(post.post_id) ? "Thu gọn" : "Xem / trao đổi"}</button>
      {openComments.includes(post.post_id) && <Comments post={post} request={request} userId={userId} manager={manager} archived={archived} onCount={delta => setPosts(old => old.map(p => p.post_id === post.post_id ? { ...p, comment_count: Math.max(0, p.comment_count + delta) } : p))} />}
    </article>)}
    {cursor !== null && <button type="button" disabled={busy || loading} onClick={() => void run(async () => { const r = await request<Post[]>(`?before=${cursor}`); setPosts(old => [...old, ...r.data.filter(post => !old.some(existing => existing.post_id === post.post_id))]); setCursor(r.next_cursor ?? null); })}>Xem thêm bài đăng</button>}
  </section>;
}
