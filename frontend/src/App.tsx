
import {
  useEffect,
  useState,
  type FormEvent,
} from "react";

import { apiRequest } from "./services/api";

import AppLayout, {
  type AppPage,
} from "./components/layout/AppLayout";

import RoleDashboard from "./pages/RoleDashboard";
import SubjectsPage from "./pages/SubjectsPage";
import DocumentsPage from "./pages/DocumentsPage";
import StudentLibraryPage from "./pages/StudentLibraryPage";
import AdminUsersPage from "./pages/AdminUsersPage";
import AdminOverviewPage from "./pages/AdminOverviewPage";
import AdminHomePage from "./pages/AdminHomePage";
import AdminTeacherRequestsPage from "./pages/AdminTeacherRequestsPage";
import AccountSettingsPage from "./pages/AccountSettingsPage";

import RagChat from "./components/RagChat";
import RegisterForm from "./components/RegisterForm";
import ForgotPasswordForm from "./components/ForgotPasswordForm";

import "./App.css";

// ======================================================
// KDOCUMENT | DAY25 - APP
//
// Giữ nguyên:
// - Login / Register OTP / Forgot Password OTP
// - Quản lý ADMIN
// - Avatar và đổi tên
// - Đổi mật khẩu
// - Xác minh giảng viên
// - Môn học, tài liệu, thư viện và RAG
//
// FIX:
// - F5 giữ nguyên trang đang mở
// - Đăng xuất xóa trang đã ghi nhớ
// - Đăng nhập lại bắt đầu từ Dashboard
// ======================================================

// [01] KIỂU DỮ LIỆU

interface User {
  user_id: number;
  full_name: string;
  email: string;
  role: string;
}

interface AuthSession {
  token: string;
  user: User;
}

interface LoginResponse {
  success: boolean;
  message?: string;
  data?: AuthSession;
}

type AuthMode = "login" | "register" | "forgot";

const SESSION_KEY = "kdocument_session";
const PAGE_KEY = "kdocument_active_page";

// ======================================================
// [02] DANH SÁCH TRANG HỢP LỆ
// ======================================================

const VALID_PAGES: readonly AppPage[] = [
  "dashboard",
  "ai",
  "subjects",
  "documents",
  "student-library",
  "admin-users",
  "admin-statistics",
  "admin-classrooms",
  "teacher-requests",
  "settings",
  "review",
];

// ======================================================
// [03] KHÔI PHỤC TRANG SAU KHI F5
//
// Nếu còn phiên đăng nhập thì lấy trang đã lưu.
// Nếu không có phiên thì về Dashboard.
// ======================================================

function loadActivePage(): AppPage {
  try {
    if (!sessionStorage.getItem(SESSION_KEY)) {
      return "dashboard";
    }

    const saved = sessionStorage.getItem(PAGE_KEY);
    if (saved === "course-materials") return "documents";

    if (
      saved &&
      VALID_PAGES.includes(saved as AppPage)
    ) {
      return saved as AppPage;
    }
  } catch {
    // Trình duyệt chặn sessionStorage.
  }

  return "dashboard";
}

// ======================================================
// [04] KHÔI PHỤC PHIÊN ĐĂNG NHẬP
// ======================================================

function loadSession(): AuthSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);

    if (!raw) return null;

    const value: unknown = JSON.parse(raw);

    if (!value || typeof value !== "object") {
      return null;
    }

    const saved = value as Partial<AuthSession>;

    if (
      !saved.token ||
      typeof saved.token !== "string" ||
      !saved.user ||
      !Number.isSafeInteger(saved.user.user_id) ||
      typeof saved.user.full_name !== "string" ||
      typeof saved.user.email !== "string" ||
      typeof saved.user.role !== "string"
    ) {
      return null;
    }

    return saved as AuthSession;
  } catch {
    return null;
  }
}

// ======================================================
// [05] COMPONENT CHÍNH
// ======================================================

export default function App() {
  // [05.1] SESSION VÀ TRANG HIỆN TẠI

  const [session, setSession] =
    useState<AuthSession | null>(loadSession);

  // FIX F5: Lấy trang đã lưu thay vì luôn Dashboard.
  const [activePage, setActivePage] =
    useState<AppPage>(loadActivePage);

  const [
    aiInitialDocumentId,
    setAiInitialDocumentId,
  ] = useState<number | null>(null);

  const [aiInitialClassId, setAiInitialClassId] = useState<number | null>(null);

  const [avatarSrc, setAvatarSrc] =
    useState<string | null>(null);

  // [05.2] FORM XÁC THỰC

  const [authMode, setAuthMode] =
    useState<AuthMode>("login");

  const [authNotice, setAuthNotice] =
    useState("");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [showPassword, setShowPassword] =
    useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // ====================================================
  // [06] FIX F5 - TỰ ĐỘNG LƯU TRANG ĐANG MỞ
  //
  // Khi chuyển menu:
  //   Lưu tên trang vào sessionStorage.
  //
  // Khi F5:
  //   loadActivePage() khôi phục lại.
  //
  // Khi không còn session:
  //   Xóa trang cũ.
  // ====================================================

  useEffect(() => {
    try {
      if (!session) {
        sessionStorage.removeItem(PAGE_KEY);
        return;
      }

      sessionStorage.setItem(PAGE_KEY, activePage);
    } catch {
      // Không để lỗi storage làm hỏng ứng dụng.
    }
  }, [activePage, session?.user.user_id]);

  // ====================================================
  // [07] TẢI ẢNH ĐẠI DIỆN KHI JWT THAY ĐỔI
  // ====================================================

  useEffect(() => {
    const token = session?.token;

    if (!token) {
      setAvatarSrc(null);
      return;
    }

    const controller = new AbortController();

    setAvatarSrc(null);

    void apiRequest<{
      success: boolean;
      data?: {
        avatar_data_url: string | null;
      };
    }>("/profile/avatar", {
      method: "GET",
      token,
      signal: controller.signal,
    })
      .then((response) => {
        if (
          !controller.signal.aborted &&
          response.success
        ) {
          setAvatarSrc(
            response.data?.avatar_data_url ?? null
          );
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          console.warn("[PROFILE AVATAR]", err);
        }
      });

    return () => controller.abort();
  }, [session?.token]);

  // ====================================================
  // [08] ĐĂNG NHẬP DÙNG CHUNG
  // ====================================================

  const signIn = async (
    loginEmail: string,
    loginPassword: string
  ) => {
    const response = await apiRequest<LoginResponse>(
      "/auth/login",
      {
        method: "POST",
        body: JSON.stringify({
          email: loginEmail.trim().toLowerCase(),
          password: loginPassword,
        }),
      }
    );

    if (
      !response.success ||
      !response.data?.token ||
      !response.data.user
    ) {
      throw new Error(
        response.message ||
          "Phản hồi đăng nhập không hợp lệ."
      );
    }

    const nextSession = response.data;

    // Đăng nhập mới phải về Dashboard.
    sessionStorage.removeItem(PAGE_KEY);

    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify(nextSession)
    );

    setSession(nextSession);
    setActivePage("dashboard");

    setAiInitialDocumentId(null);
    setAiInitialClassId(null);
    setAvatarSrc(null);

    setAuthMode("login");
    setAuthNotice("");

    setEmail("");
    setPassword("");
    setShowPassword(false);
    setError("");
  };

  // ====================================================
  // [09] XỬ LÝ FORM ĐĂNG NHẬP
  // ====================================================

  const handleLogin = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (loading) return;

    setLoading(true);
    setError("");

    try {
      await signIn(email, password);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Đăng nhập thất bại."
      );
    } finally {
      setLoading(false);
    }
  };

  // ====================================================
  // [10] TỰ ĐĂNG NHẬP SAU OTP
  // ====================================================

  const handleAutoLogin = async (
    accountEmail: string,
    accountPassword: string,
    fallbackMessage: string
  ) => {
    try {
      await signIn(accountEmail, accountPassword);
    } catch {
      sessionStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(PAGE_KEY);

      setSession(null);
      setAvatarSrc(null);

      setAuthMode("login");
      setEmail(accountEmail);
      setPassword("");
      setShowPassword(false);
      setError("");

      setAuthNotice(fallbackMessage);
    }
  };

  // [10.1] Chuyển form đăng nhập/đăng ký/quên mật khẩu

  const switchAuth = (mode: AuthMode) => {
    setAuthMode(mode);
    setAuthNotice("");
    setPassword("");
    setShowPassword(false);
    setError("");
  };

  // ====================================================
  // [11] ĐĂNG XUẤT
  //
  // Xóa cả phiên và trang đang nhớ.
  // ====================================================

  const handleLogout = () => {
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(PAGE_KEY);

    setSession(null);
    setAvatarSrc(null);

    setActivePage("dashboard");
    setAiInitialDocumentId(null);
    setAiInitialClassId(null);
    setEmail("");

    switchAuth("login");
  };

  // ====================================================
  // [12] ĐỔI MẬT KHẨU THÀNH CÔNG
  // ====================================================

  const handlePasswordChanged = (
    emailSent: boolean
  ) => {
    const accountEmail = session?.user.email || "";

    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(PAGE_KEY);

    setSession(null);
    setAvatarSrc(null);

    setActivePage("dashboard");
    setAiInitialDocumentId(null);
    setAiInitialClassId(null);

    setEmail(accountEmail);
    setPassword("");
    setShowPassword(false);

    setAuthMode("login");
    setError("");

    setAuthNotice(
      "Đổi mật khẩu thành công. " +
        "Vui lòng đăng nhập lại. " +
        (emailSent
          ? "Đã gửi email bảo mật."
          : "Email bảo mật chưa gửi được.")
    );
  };

  // ====================================================
  // [13] CẬP NHẬT TÊN HIỂN THỊ
  //
  // Giữ nguyên email, JWT và role.
  // ====================================================

  const handleNameChanged = (updatedName: string) => {
    if (!session) return;

    const nextSession: AuthSession = {
      ...session,
      user: {
        ...session.user,
        full_name: updatedName,
      },
    };

    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify(nextSession)
    );

    setSession(nextSession);
  };

  // ====================================================
  // [14] PHÂN QUYỀN THEO VAI TRÒ
  // ====================================================

  const role = session?.user.role;

  // DAY32 STAFF LIBRARY: backend đã kiểm tra quyền RAG cho cả ba vai trò.
  const canUseAi =
    role === "STUDENT" || role === "TEACHER" || role === "ADMIN";

  const canManageDocuments =
    role === "TEACHER" || role === "ADMIN";

  const canBrowseStudentLibrary = canUseAi;

  const canManageUsers =
    role === "ADMIN";

  const isPageAllowed = (page: AppPage): boolean => {
    if (page === "settings") return true;

    if (
      page === "teacher-requests" ||
      page === "admin-users" ||
      page === "admin-statistics" ||
      page === "admin-classrooms"
    ) {
      return canManageUsers;
    }

    if (page === "ai") return canUseAi;

    // Sinh viên học thông qua các lớp đã ghi danh; không mở danh mục môn.
    if (page === "subjects") return role !== "STUDENT";

    if (
      page === "documents" ||
      page === "review"
    ) {
      return canManageDocuments;
    }

    if (page === "student-library") {
      return canBrowseStudentLibrary;
    }

    return true;
  };

  // ====================================================
  // [15] ĐIỀU HƯỚNG
  // ====================================================

  const handleNavigate = (page: AppPage) => {
    if (!isPageAllowed(page)) return;

    if (page === "ai") {
      setAiInitialDocumentId(null);
      setAiInitialClassId(null);
    }

    setActivePage(page);
  };

  // ====================================================
  // [16] GIAO DIỆN ĐÃ ĐĂNG NHẬP
  // ====================================================

  if (session) {
    const { token, user } = session;

    // Nếu quyền thay đổi thì không mở trang bị cấm.
    const currentPage: AppPage =
      isPageAllowed(activePage)
        ? activePage
        : "dashboard";

    return (
      <AppLayout
        user={user}
        avatarSrc={avatarSrc}
        activePage={role === "ADMIN" && (currentPage === "documents" || currentPage === "review") ? "student-library" : currentPage}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
      >
        {currentPage === "settings" ? (
          <AccountSettingsPage
            token={token}
            user={user}
            avatarSrc={avatarSrc}
            onAvatarChanged={setAvatarSrc}
            onNameChanged={handleNameChanged}
            onPasswordChanged={handlePasswordChanged}
            onLogout={handleLogout}
          />
        ) : currentPage === "teacher-requests" &&
          canManageUsers ? (
          <AdminTeacherRequestsPage token={token} />
        ) : currentPage === "dashboard" && canManageUsers ? (
          <AdminHomePage token={token} fullName={user.full_name} onNavigate={handleNavigate} />
        ) : currentPage === "admin-statistics" &&
          canManageUsers ? (
          <AdminOverviewPage token={token} />
        ) : currentPage === "admin-users" &&
          canManageUsers ? (
          <AdminUsersPage token={token} />
        ) : currentPage === "ai" &&
          canUseAi ? (
          <RagChat
            token={token}
            role={user.role as "STUDENT" | "TEACHER" | "ADMIN"}
            initialDocumentId={aiInitialDocumentId}
            initialClassId={aiInitialClassId}
          />
        ) : currentPage === "subjects" ? (
          <SubjectsPage token={token} role={user.role} />
        ) : (currentPage === "student-library" || (role === "ADMIN" && (currentPage === "documents" || currentPage === "review"))) &&
          canBrowseStudentLibrary ? (
          <StudentLibraryPage
            key={`${user.user_id}:${currentPage}`}
            token={token}
            role={user.role}
            initialTab={currentPage === "documents" ? "common" : currentPage === "review" ? "review" : undefined}
            onManageDocuments={() => handleNavigate("documents")}
            onOpenAssistant={(documentId) => {
              setAiInitialDocumentId(documentId);
              setAiInitialClassId(null);
              setActivePage("ai");
            }}
          />
        ) : (
          currentPage === "documents" ||
          currentPage === "review"
        ) && canManageDocuments ? (
          <DocumentsPage
            token={token}
            role={user.role}
            mode={
              currentPage === "review"
                ? "review"
                : "documents"
            }
          />
        ) : (
          <RoleDashboard
            classroomsOnly={currentPage === "admin-classrooms" && canManageUsers}
            user={user}
            onNavigate={handleNavigate}
            onOpenAssistant={canUseAi ? (documentId, classId) => {
              setAiInitialDocumentId(documentId);
              setAiInitialClassId(classId);
              setActivePage("ai");
            } : undefined}
          />
        )}
      </AppLayout>
    );
  }

  // ====================================================
  // [17] GIAO DIỆN CHƯA ĐĂNG NHẬP
  // ====================================================

  return (
    <main className="login-page">
      {/* Cột giới thiệu */}

      <section className="login-intro">
        <div className="brand brand-light">
          <span className="brand-mark">K</span>
          <span>Kdocument</span>
        </div>

        <div className="intro-content">
          <span className="intro-label">
            LEARNING MANAGEMENT SYSTEM
          </span>

          <h1>
            Học tập thông minh.
            <br />
            Kiến thức trong tầm tay.
          </h1>

          <p>
            Quản lý tài liệu môn học, tìm kiếm kiến thức
            và học tập hiệu quả với trợ lý AI.
          </p>

          <div className="intro-feature">
            <span className="feature-symbol">✦</span>
            <span>
              Trợ lý AI hỏi đáp theo tài liệu
              với trích dẫn nguồn rõ ràng.
            </span>
          </div>
        </div>

        <p className="intro-footer">
          Kdocument · Hệ thống quản lý học tập
        </p>
      </section>

      {/* Cột xác thực */}

      <section className="login-panel">
        <div className="login-form-wrapper">
          <div className="mobile-brand">
            <span className="brand-mark">K</span>
            <strong>Kdocument</strong>
          </div>

          {/* Đăng ký OTP */}

          {authMode === "register" ? (
            <RegisterForm
              onSuccess={(mail, pwd) =>
                handleAutoLogin(
                  mail,
                  pwd,
                  "Đăng ký thành công nhưng chưa tự " +
                    "đăng nhập được. Vui lòng nhập " +
                    "mật khẩu để tiếp tục."
                )
              }
              onBack={() => switchAuth("login")}
            />
          ) : authMode === "forgot" ? (
            // Quên mật khẩu OTP
            <ForgotPasswordForm
              onSuccess={(mail, pwd) =>
                handleAutoLogin(
                  mail,
                  pwd,
                  "Mật khẩu đã đổi thành công nhưng " +
                    "chưa tự đăng nhập được. " +
                    "Vui lòng đăng nhập bằng mật khẩu mới."
                )
              }
              onBack={() => switchAuth("login")}
            />
          ) : (
            // Đăng nhập
            <>
              <span className="eyebrow">
                CHÀO MỪNG TRỞ LẠI
              </span>

              <h2>Đăng nhập</h2>

              <p className="form-description">
                Sử dụng tài khoản Kdocument
                để tiếp tục.
              </p>

              {authNotice && (
                <div
                  className="auth-success-notice"
                  role="status"
                >
                  <span className="material-symbols-outlined">
                    check_circle
                  </span>
                  <span>{authNotice}</span>
                </div>
              )}

              <form onSubmit={handleLogin}>
                {/* Email */}

                <div className="form-field">
                  <label htmlFor="email">
                    Địa chỉ email
                  </label>

                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    required
                    placeholder="Nhập email của bạn"
                    value={email}
                    onChange={(event) =>
                      setEmail(event.target.value)
                    }
                  />
                </div>

                {/* Mật khẩu */}

                <div className="form-field">
                  <label htmlFor="password">
                    Mật khẩu
                  </label>

                  <div className="password-field">
                    <input
                      id="password"
                      type={
                        showPassword
                          ? "text"
                          : "password"
                      }
                      autoComplete="current-password"
                      required
                      placeholder="Nhập mật khẩu"
                      value={password}
                      onChange={(event) =>
                        setPassword(event.target.value)
                      }
                    />

                    <button
                      type="button"
                      className="password-toggle"
                      onClick={() =>
                        setShowPassword(
                          (value) => !value
                        )
                      }
                      aria-label={
                        showPassword
                          ? "Ẩn mật khẩu"
                          : "Hiện mật khẩu"
                      }
                    >
                      {showPassword
                        ? "Ẩn"
                        : "Hiện"}
                    </button>
                  </div>
                </div>

                {/* Quên mật khẩu */}

                <div
                  style={{
                    textAlign: "right",
                    marginTop: 8,
                    marginBottom: 18,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => switchAuth("forgot")}
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "#7957bd",
                      font: "inherit",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                      padding: 2,
                    }}
                  >
                    Quên mật khẩu?
                  </button>
                </div>

                {error && (
                  <div className="form-error" role="alert">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  className="login-button"
                  disabled={loading}
                >
                  {loading
                    ? "Đang đăng nhập..."
                    : "Đăng nhập"}
                </button>
              </form>

              {/* Đăng ký tài khoản */}

              <p className="login-note">
                Chưa có tài khoản?{" "}
                <button
                  type="button"
                  onClick={() => switchAuth("register")}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "#7957bd",
                    font: "inherit",
                    fontWeight: 700,
                    cursor: "pointer",
                    textDecoration: "underline",
                    padding: 2,
                  }}
                >
                  Đăng ký tài khoản
                </button>
              </p>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
