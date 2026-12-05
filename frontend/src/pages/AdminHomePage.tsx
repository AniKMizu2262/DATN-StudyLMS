import type { AppPage } from "../components/layout/AppLayout";
import AdminOverviewPage from "./AdminOverviewPage";
import "./RoleDashboard.css";
import "./ClassroomHome.css";
import "./AdminHomePage.css";

interface AdminHomePageProps {
  token: string;
  fullName: string;
  onNavigate: (page: AppPage) => void;
}

const shortcuts: { page: AppPage; icon: string; label: string }[] = [
  { page: "admin-users", icon: "group", label: "Quản lý người dùng" },
  { page: "subjects", icon: "school", label: "Quản lý môn học" },
  { page: "teacher-requests", icon: "verified_user", label: "Xét duyệt giảng viên" },
  { page: "admin-classrooms", icon: "class", label: "Quản lý lớp học" },
];

export default function AdminHomePage({ token, fullName, onNavigate }: AdminHomePageProps) {
  return (
    <div className="kd-dashboard kd-classroom kd-admin-home">
      <section className="kd-dashboard__hero">
        <span className="kd-dashboard__eyebrow">KDOCUMENT LEARNING MANAGEMENT SYSTEM</span>
        <h2>Xin chào, {fullName}!</h2>
        <p>Theo dõi hoạt động và vận hành hệ thống Kdocument.</p>
      </section>
      <section className="kd-classroom__admin-links" aria-label="Điều hướng quản trị">
        {shortcuts.map(item => (
          <button key={item.page} type="button" onClick={() => onNavigate(item.page)}>
            <span className="material-symbols-outlined" aria-hidden="true">{item.icon}</span>
            {item.label}
          </button>
        ))}
      </section>
      <section className="kd-classroom__section kd-admin-home__overview">
        <AdminOverviewPage token={token} compact />
        <div className="kd-admin-home__footer">
          <button className="kd-classroom__button kd-classroom__button--quiet" type="button" onClick={() => onNavigate("admin-statistics")}>
            Xem thống kê chi tiết
            <span className="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
          </button>
        </div>
      </section>
    </div>
  );
}
