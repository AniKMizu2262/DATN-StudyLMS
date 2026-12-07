
import { useState, type ReactNode } from "react";
import "./AppLayout.css";

export type AppPage =
  | "dashboard"
  | "ai"
  | "subjects"
  | "documents"
  | "student-library"
  | "admin-users"
  | "admin-statistics"
  | "admin-classrooms"
  | "teacher-requests"
  | "settings"
  | "review";

type UserRole = "STUDENT" | "TEACHER" | "ADMIN";

interface LayoutUser {
  user_id: number;
  full_name: string;
  email: string;
  role: string;
}

interface AppLayoutProps {
  user: LayoutUser;
  avatarSrc?: string | null;
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
  onLogout: () => void;
  children: ReactNode;
}

interface MenuItem {
  label: string;
  icon: string;
  page?: AppPage;
}

const ROLE_LABELS: Record<UserRole, string> = {
  STUDENT: "Sinh viên",
  TEACHER: "Giảng viên",
  ADMIN: "Quản trị viên",
};

const ROLE_MENUS: Record<UserRole, MenuItem[]> = {
  STUDENT: [
    {
      label: "Màn hình chính",
      icon: "home",
      page: "dashboard",
    },
    {
      label: "Môn học",
      icon: "school",
      page: "subjects",
    },
    {
      label: "Thư viện tài liệu",
      icon: "folder_open",
      page: "student-library",
    },
    {
      label: "Trợ lý AI",
      icon: "auto_awesome",
      page: "ai",
    },
    {
      label: "Cài đặt",
      icon: "settings",
      page: "settings",
    },
  ],

  TEACHER: [
    {
      label: "Màn hình chính",
      icon: "home",
      page: "dashboard",
    },
    {
      label: "Môn phụ trách",
      icon: "school",
      page: "subjects",
    },
    {
      label: "Quản lý tài liệu",
      icon: "folder_open",
      page: "documents",
    },
    // DAY32 STAFF LIBRARY
    { label: "Thư viện tài liệu", icon: "local_library", page: "student-library" },
    {
      label: "Trợ lý AI",
      icon: "auto_awesome",
      page: "ai",
    },
    {
      label: "Cài đặt",
      icon: "settings",
      page: "settings",
    },
  ],

  ADMIN: [
    {
      label: "Màn hình chính",
      icon: "home",
      page: "dashboard",
    },
    {
      label: "Người dùng",
      icon: "group",
      page: "admin-users",
    },
    {
      label: "Xét duyệt giảng viên",
      icon: "verified_user",
      page: "teacher-requests",
    },
    {
      label: "Môn học",
      icon: "school",
      page: "subjects",
    },
    {
      label: "Lớp học",
      icon: "class",
      page: "admin-classrooms",
    },
    {
      label: "Thư viện tài liệu",
      icon: "local_library",
      page: "student-library",
    },
    { label: "Trợ lý AI", icon: "auto_awesome", page: "ai" },
    {
      label: "Thống kê",
      icon: "bar_chart",
      page: "admin-statistics",
    },
    {
      label: "Cài đặt",
      icon: "settings",
      page: "settings",
    },
  ],
};

function isUserRole(value: string): value is UserRole {
  return (
    value === "STUDENT" ||
    value === "TEACHER" ||
    value === "ADMIN"
  );
}

function getPageTitle(
  page: AppPage,
  role: UserRole | null
): string {
  switch (page) {
    case "dashboard":
      return "Màn hình chính";

    case "ai":
      return "Trợ lý Kdocument AI";

    case "subjects":
      return role === "TEACHER"
        ? "Môn học phụ trách"
        : "Danh sách môn học";

    case "documents":
      return role === "ADMIN"
        ? "Tài liệu dùng chung"
        : "Quản lý tài liệu";

    case "student-library":
      return "Thư viện tài liệu";

    case "admin-classrooms":
      return "Quản lý lớp học";

    case "admin-statistics":
      return "Thống kê hệ thống";

    case "admin-users":
      return "Quản lý người dùng";

    case "teacher-requests":
      return "Xét duyệt giảng viên";

    case "settings":
      return "Cài đặt tài khoản";

    case "review":
      return "Kiểm duyệt học liệu";

    default:
      return "Kdocument LMS";
  }
}

function UserAvatar({
  src,
  initial,
}: {
  src: string | null;
  initial: string;
}) {
  return (
    <div
      className="kd-user-avatar"
      style={{ overflow: "hidden" }}
    >
      {src ? (
        <img
          src={src}
          alt=""
          aria-hidden="true"
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            display: "block",
          }}
        />
      ) : (
        initial
      )}
    </div>
  );
}

export default function AppLayout({
  user,
  avatarSrc = null,
  activePage,
  onNavigate,
  onLogout,
  children,
}: AppLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] =
    useState(false);

  const role = isUserRole(user.role)
    ? user.role
    : null;

  const roleLabel = role
    ? ROLE_LABELS[role]
    : "Vai trò chưa xác định";

  const menuItems = role
    ? ROLE_MENUS[role]
    : [
        {
          label: "Màn hình chính",
          icon: "home",
          page: "dashboard" as AppPage,
        },
      ];

  const pageTitle = getPageTitle(activePage, role);

  const initial =
    user.full_name?.trim().charAt(0).toUpperCase() ||
    "U";

  const navigate = (page: AppPage) => {
    onNavigate(page);
    setMobileMenuOpen(false);
  };

  return (
    <div className="kd-shell">
      {mobileMenuOpen && (
        <button
          type="button"
          className="kd-overlay"
          aria-label="Đóng menu"
          onClick={() =>
            setMobileMenuOpen(false)
          }
        />
      )}

      <aside
        className={`kd-sidebar ${
          mobileMenuOpen ? "kd-sidebar-open" : ""
        }`}
      >
        <div className="kd-logo">
          <div className="kd-logo-icon">
            K
          </div>

          <div>
            <strong>Kdocument</strong>
            <small>Learning Management</small>
          </div>
        </div>

        <div className="kd-sidebar-label">
          KHÔNG GIAN LÀM VIỆC
        </div>

        <nav
          className="kd-nav"
          aria-label="Điều hướng chính"
        >
          {menuItems.map((item) => {
            if (!item.page) {
              return (
                <div
                  key={item.label}
                  className="kd-nav-item kd-nav-disabled"
                  title="Chức năng sẽ được triển khai sau"
                >
                  <span className="material-symbols-outlined">
                    {item.icon}
                  </span>

                  <span>{item.label}</span>

                  <small className="kd-coming-soon">
                    Sắp có
                  </small>
                </div>
              );
            }

            const page = item.page;
            const isActive = page === activePage;

            return (
              <button
                key={item.label}
                type="button"
                className={`kd-nav-item ${
                  isActive ? "kd-nav-active" : ""
                }`}
                aria-current={
                  isActive ? "page" : undefined
                }
                onClick={() => navigate(page)}
              >
                <span className="material-symbols-outlined">
                  {item.icon}
                </span>

                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="kd-sidebar-user">
          <UserAvatar
            src={avatarSrc}
            initial={initial}
          />

          <div className="kd-user-information">
            <strong>{user.full_name}</strong>
            <small>{roleLabel}</small>
          </div>
        </div>
      </aside>

      <div className="kd-main-area">
        <header className="kd-topbar">
          <div className="kd-header-left">
            <button
              type="button"
              className="kd-menu-toggle"
              aria-label="Mở menu"
              aria-expanded={mobileMenuOpen}
              onClick={() =>
                setMobileMenuOpen(
                  (open) => !open
                )
              }
            >
              <span className="material-symbols-outlined">
                menu
              </span>
            </button>

            <div>
              <div className="kd-breadcrumb">
                Kdocument / {roleLabel}
              </div>

              <h1>{pageTitle}</h1>
            </div>
          </div>

          <div className="kd-header-right">
            <div className="kd-header-account">
              <UserAvatar
                src={avatarSrc}
                initial={initial}
              />

              <div>
                <strong>
                  {user.full_name}
                </strong>

                <small>{roleLabel}</small>
              </div>
            </div>

            <button
              type="button"
              className="kd-logout"
              onClick={onLogout}
            >
              <span className="material-symbols-outlined">
                logout
              </span>

              <span>Đăng xuất</span>
            </button>
          </div>
        </header>

        <main className="kd-content">
          {children}
        </main>
      </div>
    </div>
  );
}
