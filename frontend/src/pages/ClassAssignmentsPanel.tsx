import { confirmAction } from "../components/confirmAction";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { apiRequest, apiUrl } from "../services/api";
import "./ClassAssignmentsPanel.css";
import { TeacherGradingPanel } from "./ClassSubmissionPanels";

type Status = "DRAFT" | "PUBLISHED" | "CLOSED";
type Assignment = {
  assignment_id: number;
  class_id: number;
  title: string;
  instructions: string | null;
  due_at: string | null;
  max_score: string | number;
  status: Status;
  published_at: string | null;
  attachment_name: string | null;
  attachment_size: number | null;
};
type Props = { token: string; classId: number; archived: boolean };
type ApiResponse<T> = { success: boolean; message?: string; data?: T };
type Draft = { title: string; instructions: string; due: string; score: string };
const emptyDraft = (): Draft => ({ title: "", instructions: "", due: "", score: "10" });
const labels: Record<Status, string> = { DRAFT: "Bản nháp", PUBLISHED: "Đã công bố", CLOSED: "Đã đóng" };
const quiet = "kd-classroom__button kd-classroom__button--quiet";
const primary = "kd-classroom__button";
const fileLimit = 200 * 1024 * 1024;
const fileTypes = ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.png,.jpg,.jpeg";
function sizeLabel(bytes: number | null) {
  if (!bytes) return "";
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function localInput(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
function dateLabel(value: string | null) {
  if (!value) return "Không giới hạn";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }) : "Không hợp lệ";
}
function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Không thể xử lý yêu cầu.";
}
async function request<T>(endpoint: string, token: string, options: RequestInit = {}) {
  const response = await apiRequest<ApiResponse<T>>(endpoint, { ...options, token });
  if (!response?.success || response.data === undefined) throw new Error(response?.message || "Phản hồi bài tập không hợp lệ.");
  return response.data;
}

export default function ClassAssignmentsPanel({ token, classId, archived }: Props) {
  const endpoint = `/classes/${classId}/assignments`;
  const [items, setItems] = useState<Assignment[]>([]);
  const [gradingId, setGradingId] = useState<number | null>(null);
  const [gradingBusy, setGradingBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const [filter, setFilter] = useState<Status | "ALL">("ALL");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | "NEW" | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [removeAttachment, setRemoveAttachment] = useState(false);
  const [reopenId, setReopenId] = useState<number | null>(null);
  const [reopenDue, setReopenDue] = useState("");
  const [noDeadline, setNoDeadline] = useState(false);
  const [downloading, setDownloading] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void request<Assignment[]>(endpoint, token, { signal: controller.signal })
      .then(rows => { if (!controller.signal.aborted) setItems(rows); })
      .catch(err => { if (!controller.signal.aborted) setError(errorText(err)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [endpoint, token, reload]);

  const visible = useMemo(() => items.filter(item =>
    (filter === "ALL" || item.status === filter) &&
    item.title.toLocaleLowerCase("vi").includes(query.trim().toLocaleLowerCase("vi"))
  ), [items, filter, query]);
  const locked = loading || busy || gradingBusy;
  const canWrite = !archived && !locked;
  const cancel = () => { setEditing(null); setDraft(emptyDraft()); setAttachment(null); setRemoveAttachment(false); };
  const existingAttachment = items.find(item => item.assignment_id === editing)?.attachment_name;
  const cancelReopen = () => { setReopenId(null); setReopenDue(""); setNoDeadline(false); };
  function start(item?: Assignment) {
    if (!canWrite || item?.status === "CLOSED") return;
    setError(""); setNotice("");
    setGradingId(null);
    cancelReopen(); setAttachment(null); setRemoveAttachment(false);
    setEditing(item ? item.assignment_id : "NEW");
    setDraft(item ? { title: item.title, instructions: item.instructions || "", due: localInput(item.due_at), score: String(item.max_score) } : emptyDraft());
  }
  function apply(item: Assignment) {
    setItems(previous => previous.some(row => row.assignment_id === item.assignment_id)
      ? previous.map(row => row.assignment_id === item.assignment_id ? item : row)
      : [item, ...previous]);
  }
  async function mutate(work: () => Promise<void>) {
    if (!canWrite) return;
    setBusy(true); setError(""); setNotice("");
    try { await work(); } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editing === null) return;
    await mutate(async () => {
      if (!draft.title.trim()) throw new Error("Vui lòng nhập tên bài tập.");
      const score = Number(draft.score);
      if (!/^\d+(?:\.\d{1,2})?$/.test(draft.score) || !Number.isFinite(score) || score <= 0 || score > 999.99) throw new Error("Điểm tối đa từ 0,01 đến 999,99, tối đa hai chữ số thập phân.");
      const due = draft.due ? new Date(draft.due) : null;
      if (due && !Number.isFinite(due.getTime())) throw new Error("Hạn nộp không hợp lệ.");
      const isNew = editing === "NEW";
      const payload = { title: draft.title.trim(), instructions: draft.instructions, due_at: due ? due.toISOString() : null, max_score: score, ...(isNew ? { status: "PUBLISHED" } : {}), ...(!isNew && removeAttachment ? { remove_attachment: true } : {}) };
      let body: string | FormData = JSON.stringify(payload);
      if (attachment) {
        if (!attachment.size || attachment.size > fileLimit || !/\.(pdf|docx?|xlsx?|pptx?|txt|csv|zip|png|jpe?g)$/i.test(attachment.name)) throw new Error("Tệp không hợp lệ hoặc vượt quá 200 MB.");
        const multipart = new FormData();
        multipart.append("payload", JSON.stringify(payload));
        multipart.append("attachment_name", attachment.name);
        multipart.append("attachment", attachment);
        body = multipart;
      }
      const item = await request<Assignment>(isNew ? endpoint : `${endpoint}/${editing}`, token, {
        method: isNew ? "POST" : "PATCH", body,
      });
      apply(item); cancel(); setFilter("ALL"); setQuery(""); setExpanded(item.assignment_id);
      setNotice(isNew ? "Đã giao bài tập." : "Đã cập nhật bài tập.");
    });
  }
  async function changeStatus(item: Assignment, status: "PUBLISHED" | "CLOSED", dueAt?: string | null) {
    if (!canWrite) return;
    if (status === "CLOSED" && !(await confirmAction(`Đóng bài “${item.title}”? Bạn có thể mở lại sau.`, { title: "Đóng bài tập", confirmLabel: "Đóng bài" }))) return;
    await mutate(async () => {
      const updated = await request<Assignment>(`${endpoint}/${item.assignment_id}/status`, token, { method: "PATCH", body: JSON.stringify({ status, ...(dueAt !== undefined ? { due_at: dueAt } : {}) }) });
      apply(updated); setNotice(status === "PUBLISHED" ? (item.status === "CLOSED" ? "Đã mở lại bài tập." : "Đã công bố bài tập.") : "Đã đóng bài tập.");
      cancelReopen(); setFilter("ALL");
    });
  }
  function reopen(item: Assignment) {
    if (!canWrite) return;
    if (item.due_at && Date.parse(item.due_at) <= Date.now()) {
      setError(""); setNotice(""); setReopenId(item.assignment_id); setReopenDue(""); setNoDeadline(false); setExpanded(item.assignment_id);
    } else { void changeStatus(item, "PUBLISHED"); }
  }
  function confirmReopen(item: Assignment) {
    if (noDeadline) { void changeStatus(item, "PUBLISHED", null); return; }
    const date = new Date(reopenDue);
    if (!reopenDue || !Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) {
      setError("Chọn hạn nộp mới ở tương lai hoặc không giới hạn."); return;
    }
    void changeStatus(item, "PUBLISHED", date.toISOString());
  }
  async function download(item: Assignment) {
    if (downloading !== null || !item.attachment_name) return;
    setDownloading(item.assignment_id); setError("");
    try {
      const response = await fetch(apiUrl(`${endpoint}/${item.assignment_id}/attachment`), { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.message || `Không tải được tệp (HTTP ${response.status}).`);
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url; link.download = item.attachment_name; document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) { setError(errorText(err)); }
    finally { setDownloading(null); }
  }
  async function remove(item: Assignment) {
    if (!canWrite || !(await confirmAction(`Xóa vĩnh viễn bài nháp “${item.title}”?`, { title: "Xóa bài tập nháp", confirmLabel: "Xóa bài", tone: "danger" }))) return;
    await mutate(async () => {
      await request<{ assignment_id: number }>(`${endpoint}/${item.assignment_id}`, token, { method: "DELETE" });
      setItems(rows => rows.filter(row => row.assignment_id !== item.assignment_id));
      if (expanded === item.assignment_id) setExpanded(null);
      if (editing === item.assignment_id) cancel();
      setNotice("Đã xóa bài tập nháp.");
    });
  }

  return (
    <div className="kd-classroom__panel kd-assignments">
      <div className="kd-classroom__heading kd-assignments__heading">
        <div><h3>Bài tập & Ôn tập</h3><p>Quản lý đề bài, hạn nộp và trạng thái công bố của lớp.</p></div>
        <div className="kd-assignments__actions">
          <button type="button" className={quiet} disabled={locked} onClick={() => { setGradingId(null); setReload(n => n + 1); }}><span className="material-symbols-outlined">refresh</span>Làm mới</button>
          {!archived && <button type="button" className={primary} disabled={!canWrite || editing !== null} onClick={() => start()}><span className="material-symbols-outlined">add</span>Tạo bài tập</button>}
        </div>
      </div>
      {archived && <p className="kd-classroom__hint">Lớp đã lưu trữ. Bạn chỉ có thể xem bài tập.</p>}
      {error && <div className="kd-classroom__alert kd-classroom__alert--error" role="alert">{error}</div>}
      {notice && <div className="kd-classroom__alert kd-classroom__alert--success" role="status">{notice}</div>}
      {!archived && editing !== null && (
        <form className="kd-classroom__create-form kd-assignments__form" onSubmit={event => void save(event)}>
          <h3>{editing === "NEW" ? "Giao bài tập mới" : "Chỉnh sửa bài tập"}</h3>
          <label>Tên bài tập<input required maxLength={255} value={draft.title} disabled={locked} onChange={e => setDraft(d => ({ ...d, title: e.target.value }))} placeholder="Ví dụ: Bài tập 01 - HTML cơ bản" /></label>
          <label>Nội dung và yêu cầu<textarea rows={6} maxLength={10000} value={draft.instructions} disabled={locked} onChange={e => setDraft(d => ({ ...d, instructions: e.target.value }))} placeholder="Nhập đề bài và hướng dẫn làm bài..." /></label>
          <div className="kd-classroom__fields">
            <label>Hạn nộp (không bắt buộc)<input type="datetime-local" step={1} value={draft.due} disabled={locked} onChange={e => setDraft(d => ({ ...d, due: e.target.value }))} /></label>
            <label>Điểm tối đa<input type="number" required min="0.01" max="999.99" step="0.01" value={draft.score} disabled={locked} onChange={e => setDraft(d => ({ ...d, score: e.target.value }))} /></label>
          </div>
          <div className="kd-assignments__attachment">
            <strong><span className="material-symbols-outlined" aria-hidden="true">attach_file</span> Tệp đề bài (không bắt buộc)</strong>
            {existingAttachment && !attachment && !removeAttachment && <div className="kd-assignments__file"><span>{existingAttachment}</span><button type="button" className={quiet} disabled={locked} onClick={() => setRemoveAttachment(true)}>Gỡ tệp</button></div>}
            {removeAttachment && <div className="kd-assignments__file"><span>Tệp sẽ được gỡ khi lưu.</span><button type="button" className={quiet} disabled={locked} onClick={() => setRemoveAttachment(false)}>Hoàn tác</button></div>}
            <label className="kd-assignments__file-input">{existingAttachment ? "Chọn tệp thay thế" : "Tải tệp lên"}<input type="file" accept={fileTypes} disabled={locked} onChange={event => {
              const file = event.currentTarget.files?.[0] || null;
              if (file && (!file.size || file.size > fileLimit || !/\.(pdf|docx?|xlsx?|pptx?|txt|csv|zip|png|jpe?g)$/i.test(file.name))) {
                setError("Chỉ hỗ trợ tệp hợp lệ tối đa 200 MB."); event.currentTarget.value = ""; setAttachment(null); return;
              }
              setError(""); setAttachment(file); if (file) setRemoveAttachment(false);
            }} /></label>
            {attachment && <small>{attachment.name} · {sizeLabel(attachment.size)}</small>}
            <small>PDF, Word, Excel, PowerPoint, TXT, CSV, ZIP, ảnh PNG/JPG · tối đa 200 MB.</small>
          </div>
          <p className="kd-classroom__hint">Hạn nộp theo giờ thiết bị của bạn. {editing === "NEW" ? "Bài tập được đăng ngay khi giao bài." : "Thay đổi được lưu trực tiếp vào bài tập hiện tại."}</p>
          <div className="kd-assignments__actions"><button className={primary} type="submit" disabled={!canWrite}>{busy ? "Đang lưu..." : editing === "NEW" ? "Giao bài" : "Lưu thay đổi"}</button><button className={quiet} type="button" disabled={busy} onClick={cancel}>Hủy</button></div>
        </form>
      )}
      <div className="kd-assignments__summary">
        {(["ALL", "DRAFT", "PUBLISHED", "CLOSED"] as const).map(status => (
          <button type="button" key={status} className={`kd-assignments__filter${filter === status ? " is-active" : ""}`} aria-pressed={filter === status} disabled={gradingBusy} onClick={() => { setGradingId(null); setFilter(status); }}>
            {status === "ALL" ? "Tất cả" : labels[status]} <strong>{status === "ALL" ? items.length : items.filter(item => item.status === status).length}</strong>
          </button>
        ))}
      </div>
      <label className="kd-assignments__search">Tìm bài tập<input type="search" value={query} disabled={gradingBusy} onChange={event => { setGradingId(null); setQuery(event.target.value); }} placeholder="Nhập tên bài tập..." /></label>
      {loading ? <p className="kd-classroom__empty">Đang tải bài tập...</p> : visible.length === 0 ? <p className="kd-classroom__empty">{error && items.length === 0 ? "Chưa tải được danh sách bài tập." : "Không có bài tập phù hợp."}</p> : (
        <div className="kd-assignments__list">
          {visible.map(item => (
            <article className="kd-assignments__card" key={item.assignment_id}>
              <div className="kd-assignments__card-header">
                <span className="material-symbols-outlined kd-assignments__icon" aria-hidden="true">assignment</span>
                <div className="kd-assignments__info"><strong>{item.title}</strong><small>Hạn nộp: {dateLabel(item.due_at)} · {Number(item.max_score)} điểm</small></div>
                <span className={`kd-assignments__status kd-assignments__status--${item.status.toLowerCase()}`}>{labels[item.status]}</span>
              </div>
              {expanded === item.assignment_id && <div className="kd-assignments__details"><strong>Nội dung bài tập</strong><p>{item.instructions || "Chưa có nội dung hướng dẫn."}</p>{item.published_at && <small>Công bố: {dateLabel(item.published_at)}</small>}</div>}
              {item.attachment_name && <div className="kd-assignments__file"><span className="material-symbols-outlined" aria-hidden="true">attach_file</span><span>{item.attachment_name} · {sizeLabel(item.attachment_size)}</span><button type="button" className={quiet} disabled={downloading !== null} onClick={() => void download(item)}>{downloading === item.assignment_id ? "Đang tải..." : "Tải xuống"}</button></div>}
              {!archived && item.status === "CLOSED" && reopenId === item.assignment_id && <div className="kd-assignments__attachment">
                <strong>Hạn nộp cũ đã qua</strong><small>Chọn hạn nộp mới hoặc cho phép nộp không giới hạn.</small>
                <label>Hạn nộp mới<input type="datetime-local" value={reopenDue} disabled={locked || noDeadline} onChange={event => setReopenDue(event.target.value)} /></label>
                <label className="kd-assignments__checkbox"><input type="checkbox" checked={noDeadline} disabled={locked} onChange={event => setNoDeadline(event.target.checked)} /> Không giới hạn hạn nộp</label>
                <div className="kd-assignments__actions"><button type="button" className={primary} disabled={!canWrite || (!noDeadline && !reopenDue)} onClick={() => confirmReopen(item)}>Mở lại bài</button><button type="button" className={quiet} disabled={locked} onClick={cancelReopen}>Hủy</button></div>
              </div>}
              <div className="kd-assignments__actions kd-assignments__card-actions">
                {item.status !== "DRAFT" && <button type="button" className={primary} disabled={locked || editing !== null} aria-expanded={gradingId === item.assignment_id} onClick={() => setGradingId(old => old === item.assignment_id ? null : item.assignment_id)}>{gradingId === item.assignment_id ? "Đóng danh sách bài nộp" : "Bài nộp & Chấm điểm"}</button>}
                <button type="button" className={quiet} aria-expanded={expanded === item.assignment_id} onClick={() => setExpanded(previous => previous === item.assignment_id ? null : item.assignment_id)}>{expanded === item.assignment_id ? "Thu gọn" : "Chi tiết"}</button>
                {!archived && item.status !== "CLOSED" && <button type="button" className={quiet} disabled={!canWrite || editing !== null} onClick={() => start(item)}>Chỉnh sửa</button>}
                {!archived && item.status === "DRAFT" && <>
                  <button type="button" className={`${quiet} kd-assignments__danger`} disabled={!canWrite || editing !== null} onClick={() => void remove(item)}>Xóa nháp</button>
                  <button type="button" className={primary} disabled={!canWrite || editing !== null} onClick={() => void changeStatus(item, "PUBLISHED")}>Công bố</button>
                </>}
                {!archived && item.status === "PUBLISHED" && <button type="button" className={quiet} disabled={!canWrite || editing !== null} onClick={() => void changeStatus(item, "CLOSED")}>Đóng bài</button>}
                {!archived && item.status === "CLOSED" && reopenId !== item.assignment_id && <button type="button" className={primary} disabled={!canWrite || editing !== null} onClick={() => reopen(item)}>Mở lại bài</button>}
              </div>
              {item.status !== "DRAFT" && gradingId === item.assignment_id && <TeacherGradingPanel key={item.assignment_id} token={token} classId={classId} assignmentId={item.assignment_id} maxScore={Number(item.max_score)} archived={archived} disabled={busy || loading || editing !== null} onBusy={setGradingBusy} />}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
