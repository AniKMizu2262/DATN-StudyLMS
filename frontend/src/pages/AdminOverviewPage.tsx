import { useEffect, useState } from "react";
import { apiRequest } from "../services/api";
import "./AdminOverviewPage.css";

type Count = number | string;
type Overview = {
  totals: Record<string, Count>;
  roles: { role: string; total: Count; active: Count }[];
  topDocuments: { document_id: number; title: string; questions: Count }[];
  generatedAt: string;
};
const roleLabels: Record<string, string> = { ADMIN: "Quản trị viên", TEACHER: "Giảng viên", STUDENT: "Sinh viên" };
const metrics = [
  { key: "users_total", label: "Người dùng", icon: "group", sub: "users_active", unit: "đang hoạt động" },
  { key: "subjects_total", label: "Môn học", icon: "school" },
  { key: "classes_total", label: "Lớp học", icon: "class", sub: "classes_active", unit: "đang mở" },
  { key: "documents_total", label: "Tài liệu", icon: "folder_open", sub: "documents_public_ready", unit: "công khai sẵn sàng" },
  { key: "documents_pending", label: "Tài liệu chờ duyệt", icon: "pending_actions" },
  { key: "enrollments_total", label: "Lượt tham gia lớp", icon: "groups" },
  { key: "assignments_total", label: "Bài tập đã giao", icon: "assignment" },
  { key: "submissions_total", label: "Bài nộp", icon: "upload_file", sub: "submissions_graded", unit: "đã chấm" },
  { key: "chat_sessions_total", label: "Phiên hỏi đáp AI", icon: "forum" },
  { key: "questions_total", label: "Lượt hỏi AI đã lưu", icon: "auto_awesome" },
];
const fmt = (n: Count) => Number(n).toLocaleString("vi-VN");

const homeMetricKeys = new Set(["users_total", "subjects_total", "classes_total", "documents_total", "documents_pending", "questions_total"]);

export default function AdminOverviewPage({ token, compact = false }: { token: string; compact?: boolean }) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setData(null);
    void apiRequest<{ success: boolean; data: Overview }>("/admin/overview", { token, signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        if (!result.success || !result.data) throw new Error("Dữ liệu thống kê không hợp lệ.");
        setData(result.data);
      })
      .catch((err: unknown) => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Không thể tải thống kê."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, revision]);
  return <section className="kd-admin-overview">
    <header className="kd-admin-overview__header">
      <div><h2>{compact ? "Tổng quan hệ thống" : "Thống kê hệ thống"}</h2><p>{compact ? "Các chỉ số chính của Kdocument." : "Tổng quan hoạt động của Kdocument."}</p></div>
      <button type="button" disabled={loading} onClick={() => setRevision(v => v + 1)}>↻ Làm mới</button>
    </header>
    {loading && <p role="status">Đang tải thống kê...</p>}
    {error && <p className="kd-admin-overview__error" role="alert">{error}</p>}
    {data && <>
      <div className="kd-admin-overview__metrics">
        {(compact ? metrics.filter(item => homeMetricKeys.has(item.key)) : metrics).map(item => <article key={item.key} className="kd-admin-overview__card">
          <span className="material-symbols-outlined" aria-hidden="true">{item.icon}</span>
          <p>{item.label}</p><strong>{fmt(data.totals[item.key])}</strong>
          {item.sub && <small>{fmt(data.totals[item.sub])} {item.unit}</small>}
        </article>)}
      </div>
      {!compact && (
      <div className="kd-admin-overview__columns">
        <article className="kd-admin-overview__card"><h3>Phân bố người dùng</h3>
          {Object.keys(roleLabels).map(role => {
            const row = data.roles.find(item => item.role === role);
            const total = Number(row?.total ?? 0);
            const pct = Number(data.totals.users_total) ? total / Number(data.totals.users_total) * 100 : 0;
            return <div className="kd-admin-overview__bar-row" key={role}><div><span>{roleLabels[role]}</span><strong>{fmt(total)}</strong></div>
              <div className="kd-admin-overview__track"><div style={{ width: `${pct}%` }} /></div>
              <small>{fmt(row?.active ?? 0)} đang hoạt động · {pct.toFixed(1)}%</small></div>;
          })}
        </article>
        <article className="kd-admin-overview__card"><h3>Top tài liệu được hỏi trực tiếp</h3><p>Chỉ tính lượt hỏi đã lưu có gắn ID tài liệu.</p>
          {!data.topDocuments.length ? <p>Chưa có dữ liệu.</p> : <ol className="kd-admin-overview__ranking">{data.topDocuments.map(doc => <li key={doc.document_id}><span>{doc.title}</span><strong>{fmt(doc.questions)} lượt</strong></li>)}</ol>}
        </article>
      </div>
      )}
      <small>Cập nhật: {new Date(data.generatedAt).toLocaleString("vi-VN")} · Số liệu toàn hệ thống, không bao gồm tài liệu đã xóa mềm.</small>
    </>}
  </section>;
}
