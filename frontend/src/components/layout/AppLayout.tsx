
import { useState, type ReactNode } from "react";
import "./AppLayout.css";

// ======================================================
// KDOCUMENT | DAY25 - APP LAYOUT
//
// Khung giao diện chung cho 3 vai trò:
// - STUDENT
// - TEACHER
// - ADMIN
//
// DAY25:
// - Hiển thị ảnh đại diện thật ở sidebar.
// - Hiển thị ảnh đại diện thật ở topbar.
// - Chưa có ảnh thì dùng chữ cái đầu họ tên.
// - Giữ nguyên điều hướng và menu cũ.
// ======================================================

// ======================================================
// [01] CÁC TRANG CỦA KDOCUMENT
// ======================================================

export type AppPage =
  | "dashboard"
  | "ai"
  | "subjects"
  | "documents"
  | "course-materials"
  | "student-library"
  | "admin-users"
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

  // DAY25 - Đường dẫn ảnh đại diện.
  // null nghĩa là chưa có ảnh.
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

// ======================================================
// [02] COMPONENT ẢNH ĐẠI DIỆN DÙNG CHUNG
//
// Được sử dụng tại:
// 1. Cuối sidebar.
// 2. Góc phải topbar.
//
// Nếu có avatarSrc:
//   Hiển thị ảnh người dùng.
//
// Nếu chưa có:
//   Hiển thị chữ cái đầu của họ tên.
//
// Viết thành component riêng để tránh lặp JSX.
// ======================================================

interface UserAvatarProps {
  src: string | null;
  initial: string;
}

function UserAvatar({
  src,
  initial,
}: UserAvatarProps) {
  return (
    <div
      className="kd-user-avatar"
      style={{
        overflow: "hidden",
      }}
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

// ======================================================
// [03] TÊN HIỂN THỊ CỦA CÁC VAI TRÒ
// ======================================================

const ROLE_LABELS: Record<UserRole, string> = {
  STUDENT: "Sinh viên",
  TEACHER: "Giảng viên",
  ADMIN: "Quản trị viên",
};

// ======================================================
// [04] MENU THEO VAI TRÒ
//
// Có page:
//   Nút điều hướng hoạt động.
//
// Không có page:
//   Hiển thị "Sắp có".
//
// Chỉ ADMIN có menu xét duyệt giảng viên.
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
      label: "Lịch sử hội thoại",
      icon: "history",
    },
    {
      label: "Cài đặt",
      icon: "settings",
      page: "settings",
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
    {
      label: "Quản lý tài liệu",
      icon: "folder_open",
      page: "documents",
    },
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
      page: "settings",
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
      page: "admin-users",
    },
    {
      label: "Xét duyệt giảng viên",
      icon: "verified_user",
      page: "teacher-requests",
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
      page: "settings",
    },
  ],
};

// ======================================================
// [05] KIỂM TRA VAI TRÒ HỢP LỆ
// ======================================================

function isUserRole(
  value: string
): value is UserRole {
  return (
    value === "STUDENT" ||
    value === "TEACHER" ||
    value === "ADMIN"
  );
}

// ======================================================
// [06] TIÊU ĐỀ TRANG TRÊN TOPBAR
// ======================================================

function getPageTitle(
  page: AppPage,
  role: UserRole | null
): string {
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

    case "student-library":
      return "Thư viện tài liệu";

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

// ======================================================
// [07] COMPONENT APP LAYOUT
// ======================================================

export default function AppLayout({
  user,
  avatarSrc = null,
  activePage,
  onNavigate,
  onLogout,
  children,
}: AppLayoutProps) {
  // [07.1] Trạng thái menu trên mobile.
  const [mobileMenuOpen, setMobileMenuOpen] =
    useState(false);

  // [07.2] Vai trò hiện tại.
  const role = isUserRole(user.role)
    ? user.role
    : null;

  const roleLabel = role
    ? ROLE_LABELS[role]
    : "Vai trò chưa xác định";

  // [07.3] Menu phù hợp với vai trò.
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

  // [07.4] Avatar mặc định khi chưa có ảnh.
  const initial =
    user.full_name
      ?.trim()
      .charAt(0)
      .toUpperCase() || "U";

  // [07.5] Điều hướng và đóng menu mobile.
  const navigate = (page: AppPage) => {
    onNavigate(page);
    setMobileMenuOpen(false);
  };

  // ====================================================
  // [08] GIAO DIỆN
  // ====================================================

  return (
    <div className="kd-shell">
      {/* ============================================== */}
      {/* [08.1] LỚP PHỦ TRÊN MOBILE */}
      {/* ============================================== */}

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

      {/* ============================================== */}
      {/* [08.2] SIDEBAR */}
      {/* ============================================== */}

      <aside
        className={`kd-sidebar ${
          mobileMenuOpen
            ? "kd-sidebar-open"
            : ""
        }`}
      >
        {/* LOGO KDOCUMENT */}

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

        {/* MENU THEO VAI TRÒ */}

        <nav
          className="kd-nav"
          aria-label="Điều hướng chính"
        >
          {menuItems.map((item) => {
            // Chức năng chưa triển khai.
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

            // Trang đã triển khai.
            const page = item.page;
            const isActive =
              page === activePage;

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

        {/* ============================================ */}
        {/* AVATAR + TÀI KHOẢN CUỐI SIDEBAR */}
        {/* ============================================ */}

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

      {/* ============================================== */}
      {/* [08.3] KHU VỰC CHÍNH */}
      {/* ============================================== */}

      <div className="kd-main-area">
        {/* TOPBAR */}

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

          {/* ========================================== */}
          {/* AVATAR + ĐĂNG XUẤT Ở TOPBAR */}
          {/* ========================================== */}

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

        {/* ============================================== */}
        {/* [08.4] NỘI DUNG TRANG ĐƯỢC CHỌN */}
        {/* ============================================== */}

        <main className="kd-content">
          {children}
        </main>
      </div>
    </div>
  );
}
