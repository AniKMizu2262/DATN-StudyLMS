import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiRequest, apiUrl } from "../services/api";
import "./ClassAssignmentsPanel.css";
import "./ClassSubmissionPanels.css";

type SubmissionFile = { file_id: number; original_name: string; file_size: number };
type Submission = {
  assignment_id: number;
  student_id: number;
  answer_text: string | null;
  original_name: string | null;
  file_size: number | null;
  attachments: SubmissionFile[];
  submitted_at: string;
  score: number | string | null;
  feedback: string | null;
  graded_at: string | null;
};
type Assignment = {
  assignment_id: number;
  title: string;
  instructions: string | null;
  due_at: string | null;
  max_score: number | string;
  status: "DRAFT" | "PUBLISHED" | "CLOSED";
  attachment_name: string | null;
  attachment_size: number | null;
  my_submission: Submission | null;
};
type Member = { student_id: number; full_name: string; email: string; submission: Submission | null };
type Props = { token: string; classId: number; archived: boolean };
type Filter = "ALL" | "TODO" | "SUBMITTED" | "GRADED";
const button = "kd-classroom__button";
const quiet = `${button} kd-classroom__button--quiet`;
const extensions = /\.(pdf|docx?|xlsx?|pptx?|txt|csv|zip|png|jpe?g)$/i;
const fileTypes = ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.png,.jpg,.jpeg";
const maxBytes = 200 * 1024 * 1024;
const maxFiles = 5;
const maxTotalBytes = 200 * 1024 * 1024;
function attachmentsOf(s: Submission | null): SubmissionFile[] {
  return s?.attachments ?? (s?.original_name && s.file_size ? [{ file_id: 1, original_name: s.original_name, file_size: s.file_size }] : []);
}
function dateText(value: string | null) {
  if (!value) return "Không giới hạn";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }) : "Không hợp lệ";
}
function sizeText(size: number | null) {
  if (!size) return "";
  return size >= 1048576 ? `${(size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`;
}
function message(err: unknown) { return err instanceof Error ? err.message : "Không thể xử lý yêu cầu."; }
async function request<T>(endpoint: string, token: string, options: RequestInit = {}) {
  const result = await apiRequest<{ success: boolean; message?: string; data?: T }>(endpoint, { ...options, token });
  if (!result?.success || result.data === undefined) throw new Error(result?.message || "Phản hồi API không hợp lệ.");
  return result.data;
}
function submissionStatus(s: Submission | null): Exclude<Filter, "ALL"> {
  return !s ? "TODO" : s.score !== null ? "GRADED" : "SUBMITTED";
}
const labels: Record<Filter, string> = { ALL: "Tất cả", TODO: "Chưa nộp", SUBMITTED: "Chờ chấm", GRADED: "Đã chấm" };
function Status({ value }: { value: Exclude<Filter, "ALL"> }) {
  return <span className={`kd-submissions__badge kd-submissions__badge--${value.toLowerCase()}`}>{labels[value]}</span>;
}
function Alert({ error, notice }: { error: string; notice?: string }) {
  return <>{error && <div role="alert" className="kd-classroom__alert kd-classroom__alert--error">{error}</div>}{notice && <div role="status" className="kd-classroom__alert kd-classroom__alert--success">{notice}</div>}</>;
}
function FileDownload({ name, size, endpoint, token }: { name: string; size: number | null; endpoint: string; token: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function download() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const res = await fetch(apiUrl(endpoint), { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.message || `Không tải được tệp (HTTP ${res.status}).`);
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a"); a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  }
  return <div className="kd-submissions__download">
    <div className="kd-assignments__file"><span className="material-symbols-outlined" aria-hidden="true">attach_file</span><span>{name} {size ? `· ${sizeText(size)}` : ""}</span><button type="button" className={quiet} disabled={busy} onClick={() => void download()}>{busy ? "Đang tải..." : "Tải xuống"}</button></div>
    <Alert error={error} />
  </div>;
}
function Summary({ statuses, filter, setFilter }: { statuses: Exclude<Filter, "ALL">[]; filter: Filter; setFilter: (f: Filter) => void }) {
  return <div className="kd-assignments__summary">{(["ALL", "TODO", "SUBMITTED", "GRADED"] as const).map(key => <button type="button" key={key} className={`kd-assignments__filter${key === filter ? " is-active" : ""}`} aria-pressed={filter === key} onClick={() => setFilter(key)}>{labels[key]} <strong>{key === "ALL" ? statuses.length : statuses.filter(s => s === key).length}</strong></button>)}</div>;
}
function blockReason(item: Assignment, archived: boolean, now: number) {
  if (archived) return "Lớp đã lưu trữ, chỉ có thể xem bài tập.";
  if (item.my_submission && item.my_submission.score !== null) return "Bài đã được chấm điểm, không thể nộp lại.";
  if (item.status !== "PUBLISHED") return "Bài tập đã đóng, không nhận bài nộp.";
  if (item.due_at && Date.parse(item.due_at) <= now) return "Đã hết hạn nộp bài.";
  return "";
}
function StudentDetail({ item, endpoint, token, archived, now, onSaved, onRefresh, onBusy }: { item: Assignment; endpoint: string; token: string; archived: boolean; now: number; onSaved: (s: Submission) => void; onRefresh: () => void; onBusy: (b: boolean) => void }) {
  const current = item.my_submission;
  const [answer, setAnswer] = useState(current?.answer_text || "");
  const [files, setFiles] = useState<File[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const [keepIds, setKeepIds] = useState<number[]>(() => attachmentsOf(current).map(f => f.file_id));
  const previousFiles = attachmentsOf(current);
  const keptFiles = previousFiles.filter(f => keepIds.includes(f.file_id));
  const selectedCount = keptFiles.length + files.length;
  const selectedBytes = keptFiles.reduce((sum, f) => sum + f.file_size, 0) + files.reduce((sum, f) => sum + f.size, 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const blocked = blockReason(item, archived, now);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || blockReason(item, archived, Date.now())) return;
    setError(""); setNotice("");
    if (!answer.trim() && !selectedCount) { setError("Hãy nhập nội dung hoặc chọn file bài làm."); return; }
    if (selectedCount > maxFiles || selectedBytes > maxTotalBytes) { setError("Tối đa 5 tệp, tổng dung lượng 200 MB."); return; }
    if (files.some(f => !f.size || f.size > maxBytes || !extensions.test(f.name) || f.name.length > 255)) { setError("Tệp không hợp lệ hoặc vượt quá 200 MB."); return; }
    setBusy(true); onBusy(true);
    try {
      const payload = { answer_text: answer, keep_file_ids: keepIds };
      let body: string | FormData = JSON.stringify(payload);
      if (files.length) {
        const form = new FormData();
        form.append("payload", JSON.stringify(payload));
        form.append("attachment_names", JSON.stringify(files.map(f => f.name)));
        files.forEach(f => form.append("attachment", f));
        body = form;
      }
      const saved = await request<Submission>(`${endpoint}/submission`, token, { method: "PUT", body });
      onSaved(saved); setAnswer(saved.answer_text || ""); setFiles([]); if (fileInput.current) fileInput.current.value = "";
      setKeepIds(attachmentsOf(saved).map(f => f.file_id));
      setNotice(current ? "Đã nộp lại bài thành công." : "Đã nộp bài thành công.");
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); onBusy(false); }
  }
  return <div className="kd-submissions__detail">
    <div className="kd-assignments__details"><strong>Nội dung đề bài</strong><p>{item.instructions || "Không có hướng dẫn bổ sung."}</p>
      {item.attachment_name && <FileDownload name={item.attachment_name} size={item.attachment_size} token={token} endpoint={`${endpoint}/attachment`} />}
    </div>
    {current && <div className="kd-submissions__result"><div className="kd-submissions__row"><strong>Bài đã nộp</strong><small>{dateText(current.submitted_at)}</small></div>
      {current.answer_text && <p className="kd-submissions__text">{current.answer_text}</p>}
      {previousFiles.map(f => <FileDownload key={f.file_id} name={f.original_name} size={f.file_size} token={token} endpoint={`${endpoint}/submission/attachment/${f.file_id}`} />)}
      {current.score !== null && <div className="kd-submissions__grade-result"><strong>{Number(current.score)} / {Number(item.max_score)} điểm</strong><p className="kd-submissions__text">{current.feedback || "Chưa có nhận xét."}</p>{current.graded_at && <small>Chấm ngày: {dateText(current.graded_at)}</small>}</div>}
    </div>}
    <Alert error={error} notice={notice} />
    {blocked ? <p className="kd-classroom__hint">{blocked}</p> : <form className="kd-classroom__create-form kd-submissions__form" onSubmit={event => void submit(event)}>
      <h3>{current ? "Cập nhật bài làm" : "Bài làm của bạn"}</h3>
      <label>Nội dung bài làm<textarea rows={5} maxLength={10000} value={answer} disabled={busy} onChange={e => setAnswer(e.target.value)} placeholder="Nhập bài làm hoặc lời nhắn cho giảng viên..." /></label>
      <div className="kd-assignments__attachment"><strong><span className="material-symbols-outlined" aria-hidden="true">upload_file</span> Tệp bài làm</strong>
        {previousFiles.map(f => <label className="kd-assignments__checkbox kd-submissions__keep" key={f.file_id}><input type="checkbox" checked={keepIds.includes(f.file_id)} disabled={busy} onChange={e => {
          const checked = e.target.checked;
          if (checked && (selectedCount >= maxFiles || selectedBytes + f.file_size > maxTotalBytes)) { setError("Tối đa 5 tệp, tổng dung lượng 200 MB."); return; }
          setKeepIds(old => checked ? [...old, f.file_id] : old.filter(id => id !== f.file_id)); setError("");
        }} /> Giữ: {f.original_name} · {sizeText(f.file_size)}</label>)}
        <label>Chọn thêm tệp (tùy chọn)<input type="file" multiple accept={fileTypes} disabled={busy || selectedCount >= maxFiles} ref={fileInput} onChange={e => {
          const chosen = Array.from(e.currentTarget.files || []);
          e.currentTarget.value = "";
          if (chosen.some(f => !f.size || f.size > maxBytes || !extensions.test(f.name) || f.name.length > 255)) { setError("Chỉ hỗ trợ tệp hợp lệ tối đa 200 MB mỗi tệp."); return; }
          const next = [...files];
          for (const f of chosen) if (!next.some(old => old.name === f.name && old.size === f.size && old.lastModified === f.lastModified)) next.push(f);
          if (keptFiles.length + next.length > maxFiles || keptFiles.reduce((sum, f) => sum + f.file_size, 0) + next.reduce((sum, f) => sum + f.size, 0) > maxTotalBytes) { setError("Tối đa 5 tệp, tổng dung lượng 200 MB."); return; }
          setFiles(next); setError("");
        }} /></label>
        {files.map((f, i) => <div className="kd-assignments__file" key={`${f.name}:${f.size}:${f.lastModified}:${i}`}><span>{f.name} · {sizeText(f.size)}</span><button type="button" className={quiet} disabled={busy} onClick={() => { setFiles(old => old.filter((_, index) => index !== i)); setError(""); }}>Bỏ chọn</button></div>)}
        <small>{selectedCount}/{maxFiles} tệp · {selectedBytes ? sizeText(selectedBytes) : "0 MB"} / 200 MB</small>
        <small>PDF, Word, Excel, PowerPoint, TXT, CSV, ZIP, PNG/JPG · tối đa 200 MB mỗi tệp. Chọn nhiều file cùng lúc hoặc bổ sung từng lượt.</small>
      </div>
      <div className="kd-assignments__actions"><button type="submit" className={button} disabled={busy}>{busy ? "Đang nộp..." : current ? "Nộp lại bài" : "Nộp bài"}</button><button type="button" className={quiet} disabled={busy} onClick={onRefresh}>Tải lại dữ liệu</button></div>
    </form>}
  </div>;
}
export function StudentAssignmentsPanel({ token, classId, archived }: Props) {
  const endpoint = `/classes/${classId}/assignments`;
  const [items, setItems] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 15000); return () => window.clearInterval(timer); }, []);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError("");
    void request<Assignment[]>(endpoint, token, { signal: controller.signal }).then(rows => { if (!controller.signal.aborted) setItems(rows); }).catch(err => { if (!controller.signal.aborted) setError(message(err)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [endpoint, token, reload]);
  const visible = items.filter(item => (busy && expanded === item.assignment_id) || ((filter === "ALL" || submissionStatus(item.my_submission) === filter) && item.title.toLocaleLowerCase("vi").includes(query.trim().toLocaleLowerCase("vi"))));
  function refresh() { setReload(n => n + 1); setExpanded(null); }
  return <div className="kd-classroom__panel kd-assignments kd-submissions">
    <div className="kd-classroom__heading kd-assignments__heading"><div><h3>Bài tập & Ôn tập</h3><p>Xem đề bài, nộp bài làm và theo dõi kết quả học tập.</p></div><button type="button" className={quiet} disabled={loading || busy} onClick={refresh}>Làm mới</button></div>
    {archived && <p className="kd-classroom__hint">Lớp đã lưu trữ. Bạn chỉ có thể xem dữ liệu cũ.</p>}
    <Alert error={error} />
    <Summary statuses={items.map(item => submissionStatus(item.my_submission))} filter={filter} setFilter={value => { if (!busy) { setFilter(value); setExpanded(null); } }} />
    <label className="kd-assignments__search">Tìm bài tập<input type="search" disabled={busy} value={query} onChange={e => { setQuery(e.target.value); setExpanded(null); }} placeholder="Nhập tên bài tập..." /></label>
    {loading ? <p className="kd-classroom__empty">Đang tải bài tập...</p> : !visible.length ? <p className="kd-classroom__empty">{error ? "Không tải được danh sách." : "Không có bài tập phù hợp."}</p> : <div className="kd-assignments__list">{visible.map(item => <article className="kd-assignments__card" key={item.assignment_id}>
      <div className="kd-assignments__card-header"><span className="material-symbols-outlined kd-assignments__icon" aria-hidden="true">assignment</span><div className="kd-assignments__info"><strong>{item.title}</strong><small>Hạn nộp: {dateText(item.due_at)} · {Number(item.max_score)} điểm</small>{item.status === "CLOSED" ? <small>Đã đóng</small> : item.due_at && Date.parse(item.due_at) <= now ? <small>Đã hết hạn</small> : null}</div><Status value={submissionStatus(item.my_submission)} />{item.my_submission && item.my_submission.score !== null && <strong className="kd-submissions__score">{Number(item.my_submission.score)}/{Number(item.max_score)}</strong>}</div>
      <div className="kd-assignments__actions kd-assignments__card-actions"><button type="button" className={quiet} disabled={busy} aria-expanded={expanded === item.assignment_id} onClick={() => setExpanded(old => old === item.assignment_id ? null : item.assignment_id)}>{expanded === item.assignment_id ? "Thu gọn" : "Xem bài tập"}</button></div>
      {expanded === item.assignment_id && <StudentDetail key={item.assignment_id} item={item} endpoint={`${endpoint}/${item.assignment_id}`} token={token} archived={archived} now={now} onBusy={setBusy} onRefresh={refresh} onSaved={submission => { setItems(old => old.map(row => row.assignment_id === item.assignment_id ? { ...row, my_submission: submission } : row)); setFilter("ALL"); }} />}
    </article>)}</div>}
  </div>;
}

function GradeForm({ member, endpoint, token, maxScore, onSaved, onBusy, disabled }: { member: Member; endpoint: string; token: string; maxScore: number; onSaved: (s: Submission) => void; onBusy: (b: boolean) => void; disabled: boolean }) {
  const submission = member.submission!;
  const [score, setScore] = useState(submission.score === null ? "" : String(submission.score));
  const [feedback, setFeedback] = useState(submission.feedback || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function grade(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || disabled) return;
    setError(""); setNotice("");
    if (!/^\d+(?:\.\d{1,2})?$/.test(score) || Number(score) < 0 || Number(score) > maxScore) { setError(`Điểm phải từ 0 đến ${maxScore}, tối đa hai chữ số thập phân.`); return; }
    setBusy(true); onBusy(true);
    try {
      const saved = await request<Submission>(`${endpoint}/${member.student_id}/grade`, token, { method: "PATCH", body: JSON.stringify({ score: Number(score), feedback }) });
      onSaved(saved); setNotice("Đã lưu điểm và nhận xét.");
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); onBusy(false); }
  }
  return <form className="kd-classroom__create-form kd-submissions__form" onSubmit={event => void grade(event)}>
    <label>Điểm / {maxScore}<input required type="number" min="0" max={maxScore} step="0.01" value={score} disabled={busy || disabled} onChange={e => setScore(e.target.value)} /></label>
    <label>Nhận xét<textarea rows={3} maxLength={10000} value={feedback} disabled={busy || disabled} onChange={e => setFeedback(e.target.value)} placeholder="Nhận xét của giảng viên..." /></label>
    <Alert error={error} notice={notice} /><div className="kd-assignments__actions"><button type="submit" className={button} disabled={busy || disabled}>{busy ? "Đang lưu..." : submission.score === null ? "Lưu điểm" : "Cập nhật điểm"}</button></div>
  </form>;
}
export function TeacherGradingPanel({ token, classId, assignmentId, maxScore, archived, disabled, onBusy }: Props & { assignmentId: number; maxScore: number; disabled: boolean; onBusy: (b: boolean) => void }) {
  const endpoint = `/classes/${classId}/assignments/${assignmentId}/submissions`;
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError("");
    void request<Member[]>(endpoint, token, { signal: controller.signal }).then(rows => { if (!controller.signal.aborted) setMembers(rows); }).catch(err => { if (!controller.signal.aborted) setError(message(err)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [endpoint, token, reload]);
  const visible = members.filter(member => (busy && expanded === member.student_id) || ((filter === "ALL" || submissionStatus(member.submission) === filter) && `${member.full_name} ${member.email}`.toLocaleLowerCase("vi").includes(query.trim().toLocaleLowerCase("vi"))));
  return <section className="kd-submissions kd-submissions__grading">
    <div className="kd-submissions__row"><h3>Bài nộp của sinh viên</h3><button type="button" className={quiet} disabled={loading || busy || disabled} onClick={() => { setExpanded(null); setReload(n => n + 1); }}>Làm mới</button></div>
    {archived && <p className="kd-classroom__hint">Lớp đã lưu trữ, chỉ xem điểm và bài làm.</p>}
    <Alert error={error} />
    <Summary statuses={members.map(member => submissionStatus(member.submission))} filter={filter} setFilter={value => { if (!busy && !disabled) { setFilter(value); setExpanded(null); } }} />
    <label className="kd-assignments__search">Tìm sinh viên<input type="search" disabled={busy || disabled} value={query} onChange={e => { setQuery(e.target.value); setExpanded(null); }} placeholder="Tên hoặc email..." /></label>
    {loading ? <p className="kd-classroom__empty">Đang tải bài nộp...</p> : !visible.length ? <p className="kd-classroom__empty">{error ? "Không tải được danh sách." : "Không có sinh viên phù hợp."}</p> : <div className="kd-assignments__list">{visible.map(member => {
      const s = member.submission;
      return <article key={member.student_id} className="kd-submissions__member"><div className="kd-assignments__card-header"><span className="material-symbols-outlined kd-assignments__icon" aria-hidden="true">person</span><div className="kd-assignments__info"><strong>{member.full_name}</strong><small>{member.email}</small>{s && <small>Nộp: {dateText(s.submitted_at)}</small>}</div><Status value={submissionStatus(s)} />{s && s.score !== null && <strong className="kd-submissions__score">{Number(s.score)}/{maxScore}</strong>}{s && <button type="button" className={quiet} disabled={busy || disabled} aria-expanded={expanded === member.student_id} onClick={() => setExpanded(old => old === member.student_id ? null : member.student_id)}>{expanded === member.student_id ? "Thu gọn" : "Xem & chấm bài"}</button>}</div>
        {s && expanded === member.student_id && <div className="kd-submissions__detail"><div className="kd-assignments__details"><strong>Bài làm</strong><p>{s.answer_text || "Không có nội dung văn bản."}</p>{attachmentsOf(s).map(f => <FileDownload key={f.file_id} name={f.original_name} size={f.file_size} token={token} endpoint={`${endpoint}/${member.student_id}/attachment/${f.file_id}`} />)}</div>
          {archived ? <div className="kd-submissions__result"><strong>{s.score === null ? "Chưa chấm điểm" : `${Number(s.score)}/${maxScore} điểm`}</strong><p className="kd-submissions__text">{s.feedback || "Chưa có nhận xét."}</p></div> : <GradeForm member={member} endpoint={endpoint} token={token} maxScore={maxScore} disabled={disabled} onBusy={value => { setBusy(value); onBusy(value); }} onSaved={saved => { setMembers(old => old.map(row => row.student_id === member.student_id ? { ...row, submission: saved } : row)); setFilter("ALL"); }} />}
        </div>}
      </article>;
    })}</div>}
  </section>;
}
