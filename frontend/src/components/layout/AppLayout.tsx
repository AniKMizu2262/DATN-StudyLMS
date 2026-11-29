
import { useState, type ReactNode } from "react";
import "./AppLayout.css";

// ======================================================
// KDOCUMENT - DAY22
// KHUNG GIAO DIỆN CHUNG CHO 3 VAI TRÒ
// ======================================================

export type AppPage =
  | "dashboard"
  | "ai"
  | "subjects"
  | "documents"
  | "course-materials"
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

// ======================================================
// TÊN HIỂN THỊ THEO VAI TRÒ
// ======================================================

const ROLE_LABELS: Record<UserRole, string> = {
  STUDENT: "Sinh viên",
  TEACHER: "Giảng viên",
  ADMIN: "Quản trị viên",
};

// ======================================================
// MENU SIDEBAR
// ======================================================

const ROLE_MENUS: Record<UserRole, MenuItem[]> = {
  STUDENT: [
    {
      label: "Tổng quan",
      icon: "space_dashboard",
      page: "dashboard",
    },
    {
      label: "Môn học",
      icon: "school",
      page: "subjects",
    },
    {
      label: "Tài liệu",
      icon: "folder_open",
    },
    {
      label: "Trợ lý AI",
      icon: "auto_awesome",
      page: "ai",
    },
    {
      label: "Lịch sử hội thoại",
      icon: "history",
    },
    {
      label: "Cài đặt",
      icon: "settings",
    },
  ],

  TEACHER: [
    {
      label: "Tổng quan",
      icon: "space_dashboard",
      page: "dashboard",
    },
    {
      label: "Môn phụ trách",
      icon: "school",
      page: "subjects",
    },

    // DAY22: UPLOAD + DUYỆT + RAG + LỊCH SỬ
    {
      label: "Quản lý tài liệu",
      icon: "folder_open",
      page: "documents",
    },

    // DAY22: CHỈNH SỬA THEO MÔN
    {
      label: "Học liệu theo môn",
      icon: "library_books",
      page: "course-materials",
    },

    {
      label: "Trợ lý AI",
      icon: "auto_awesome",
      page: "ai",
    },
    {
      label: "Cài đặt",
      icon: "settings",
    },
  ],

  ADMIN: [
    {
      label: "Tổng quan",
      icon: "space_dashboard",
      page: "dashboard",
    },
    {
      label: "Người dùng",
      icon: "group",
    },
    {
      label: "Phân quyền",
      icon: "admin_panel_settings",
    },
    {
      label: "Môn học",
      icon: "school",
      page: "subjects",
    },
    {
      label: "Tài liệu dùng chung",
      icon: "folder_shared",
      page: "documents",
    },
    {
      label: "Thống kê",
      icon: "bar_chart",
    },
    {
      label: "Cài đặt",
      icon: "settings",
    },
  ],
};

// ======================================================
// HELPERS
// ======================================================

const isUserRole = (
  value: string
): value is UserRole => {
  return (
    value === "STUDENT" ||
    value === "TEACHER" ||
    value === "ADMIN"
  );
};

const getPageTitle = (
  page: AppPage,
  role: UserRole | null
): string => {
  switch (page) {
    case "dashboard":
      return "Tổng quan";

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

    case "course-materials":
      return "Học liệu theo môn";

    // Giữ tương thích với điều hướng cũ.
    case "review":
      return "Kiểm duyệt học liệu";

    default:
      return "Kdocument LMS";
  }
};

// ======================================================
// APP LAYOUT
// ======================================================

function AppLayout({
  user,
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

  const menuItems: MenuItem[] = role
    ? ROLE_MENUS[role]
    : [
        {
          label: "Tổng quan",
          icon: "space_dashboard",
          page: "dashboard",
        },
      ];

  const pageTitle = getPageTitle(
    activePage,
    role
  );

  const initial =
    user.full_name
      ?.trim()
      .charAt(0)
      .toUpperCase() || "U";

  const handleNavigate = (page: AppPage) => {
    onNavigate(page);
    setMobileMenuOpen(false);
  };

  return (
    <div className="kd-shell">
      {/* LỚP PHỦ NỀN TRÊN MOBILE */}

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

      {/* SIDEBAR */}

      <aside
        className={`kd-sidebar ${
          mobileMenuOpen
            ? "kd-sidebar-open"
            : ""
        }`}
      >
        {/* LOGO */}

        <div className="kd-logo">
          <div className="kd-logo-icon">
            K
          </div>

          <div>
            <strong>Kdocument</strong>
            <small>
              Learning Management
            </small>
          </div>
        </div>

        <div className="kd-sidebar-label">
          KHÔNG GIAN LÀM VIỆC
        </div>

        {/* MENU THEO VAI TRÒ */}

        <nav
          className="kd-nav"
          aria-label="Điều hướng chính"
        >
          {menuItems.map((item) => {
            const page = item.page;

            const isActive =
              page !== undefined &&
              page === activePage;

            if (!page) {
              return (
                <div
                  key={item.label}
                  className="kd-nav-item kd-nav-disabled"
                  title="Chức năng sẽ được triển khai sau"
                >
                  <span className="material-symbols-outlined">
                    {item.icon}
                  </span>

                  <span>
                    {item.label}
                  </span>

                  <small className="kd-coming-soon">
                    Sắp có
                  </small>
                </div>
              );
            }

            return (
              <button
                key={item.label}
                type="button"
                className={`kd-nav-item ${
                  isActive
                    ? "kd-nav-active"
                    : ""
                }`}
                aria-current={
                  isActive
                    ? "page"
                    : undefined
                }
                onClick={() =>
                  handleNavigate(page)
                }
              >
                <span className="material-symbols-outlined">
                  {item.icon}
                </span>

                <span>
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>

        {/* THÔNG TIN TÀI KHOẢN */}

        <div className="kd-sidebar-user">
          <div className="kd-user-avatar">
            {initial}
          </div>

          <div className="kd-user-information">
            <strong>
              {user.full_name}
            </strong>

            <small>
              {roleLabel}
            </small>
          </div>
        </div>
      </aside>

      {/* KHU VỰC NỘI DUNG */}

      <div className="kd-main-area">
        {/* HEADER */}

        <header className="kd-topbar">
          <div className="kd-header-left">
            <button
              type="button"
              className="kd-menu-toggle"
              aria-label="Mở menu"
              aria-expanded={mobileMenuOpen}
              onClick={() =>
                setMobileMenuOpen(
                  !mobileMenuOpen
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

              <h1>
                {pageTitle}
              </h1>
            </div>
          </div>

          {/* TÀI KHOẢN + ĐĂNG XUẤT */}

          <div className="kd-header-right">
            <div className="kd-header-account">
              <div className="kd-user-avatar">
                {initial}
              </div>

              <div>
                <strong>
                  {user.full_name}
                </strong>

                <small>
                  {roleLabel}
                </small>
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

              <span>
                Đăng xuất
              </span>
            </button>
          </div>
        </header>

        {/* NỘI DUNG TRANG ĐANG MỞ */}

        <main className="kd-content">
          {children}
        </main>
      </div>
    </div>
  );
}

export default AppLayout;
