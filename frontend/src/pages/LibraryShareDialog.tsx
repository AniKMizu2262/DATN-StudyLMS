import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiRequest } from "../services/api";

type Classroom = { class_id: number; class_name: string; subject_id: number; status: string };
type Props = {
  token: string;
  document: { document_id: number; subject_id: number | null; title: string };
  onClose: () => void;
  onPosted: (className: string) => void;
};
type Result<T> = { success: boolean; data: T; message?: string };

/** Soạn bài đăng trực tiếp từ thư viện; API lớp kiểm tra lại quyền và PDF khi đăng. */
export default function LibraryShareDialog({ token, document: doc, onClose, onPosted }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const [classes, setClasses] = useState<Classroom[]>([]);
  const [selected, setSelected] = useState("");
  const [title, setTitle] = useState(`Học liệu: ${doc.title}`.slice(0, 255));
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    apiRequest<Result<Classroom[]>>("/classes/mine", { token, signal: controller.signal })
      .then(result => {
        if (!result.success) throw new Error(result.message || "Không tải được lớp học.");
        if (controller.signal.aborted) return;
        const eligible = result.data.filter(c => doc.subject_id !== null && Number(c.subject_id) === Number(doc.subject_id) && c.status === "ACTIVE");
        setClasses(eligible);
        if (eligible.length === 1) setSelected(String(eligible[0].class_id));
      })
      .catch(e => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Không tải được lớp học."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, doc.subject_id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const classroom = classes.find(c => String(c.class_id) === selected);
    if (inFlight.current || !classroom || !title.trim()) return;
    inFlight.current = true;
    setBusy(true); setError("");
    try {
      const result = await apiRequest<Result<unknown>>(`/classes/${classroom.class_id}/posts`, {
        token, method: "POST",
        body: JSON.stringify({ title: title.trim(), content: content.trim(), document_ids: [doc.document_id] }),
      });
      if (!result.success) throw new Error(result.message || "Không thể đăng học liệu.");
      onPosted(classroom.class_name);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể đăng học liệu.");
    } finally { inFlight.current = false; setBusy(false); }
  }

  return <dialog ref={dialog} className="kd-library-share-dialog" aria-labelledby="kd-library-share-title" onCancel={e => { e.preventDefault(); if (!inFlight.current) onClose(); }}>
    <form onSubmit={submit}>
      <div className="kd-library-line"><div><h3 id="kd-library-share-title">Sử dụng trong lớp học</h3><p>Soạn bài đăng mới từ học liệu đã chọn.</p></div><button type="button" aria-label="Đóng" className="kd-documents__secondary" disabled={busy} onClick={onClose}>×</button></div>
      <div className="kd-library-share-file"><span className="material-symbols-outlined" aria-hidden="true">picture_as_pdf</span><strong>{doc.title}</strong></div>
      {error && <p className="kd-documents__error" role="alert">{error}</p>}
      {loading ? <p role="status">Đang tải lớp học...</p> : !classes.length ? <p>Không có lớp đang mở cùng môn học mà bạn được quản lý. Tài liệu dùng chung hoặc khác môn chưa hỗ trợ đính kèm.</p> : <>
        <label>Lớp học<select required value={selected} disabled={busy} onChange={e => setSelected(e.target.value)}><option value="">Chọn lớp...</option>{classes.map(c => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}</select></label>
        <label>Tiêu đề bài đăng<input required maxLength={255} value={title} disabled={busy} onChange={e=>setTitle(e.target.value)}/></label>
        <label>Nội dung hướng dẫn<textarea rows={4} maxLength={12000} value={content} disabled={busy} onChange={e=>setContent(e.target.value)} placeholder="Nhập lời hướng dẫn cho sinh viên..."/></label>
      </>}
      <div className="kd-library-inline kd-library-share-actions"><button type="button" className="kd-documents__secondary" disabled={busy} onClick={onClose}>Hủy</button><button className="kd-documents__primary" type="submit" disabled={busy||loading||!selected||!title.trim()}>{busy?"Đang đăng...":"Đăng bài"}</button></div>
    </form>
  </dialog>;
}
