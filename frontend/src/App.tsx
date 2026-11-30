
import { useState, type FormEvent } from "react";

import { apiRequest } from "./services/api";
import AppLayout, {
  type AppPage,
} from "./components/layout/AppLayout";

import RoleDashboard from "./pages/RoleDashboard";
import SubjectsPage from "./pages/SubjectsPage";
import DocumentsPage from "./pages/DocumentsPage";
import CourseMaterialsPage from "./pages/CourseMaterialsPage";
import StudentLibraryPage from "./pages/StudentLibraryPage";
import AdminUsersPage from "./pages/AdminUsersPage";
import RagChat from "./components/RagChat";
import RegisterForm from "./components/RegisterForm";
import ForgotPasswordForm from "./components/ForgotPasswordForm";

import "./App.css";

// ======================================================
// KDOCUMENT - DAY24 | XÁC THỰC VÀ ĐIỀU HƯỚNG
//
// Chức năng:
// 1. Đăng nhập bằng email/mật khẩu.
// 2. Đăng ký STUDENT qua OTP, sau đó tự đăng nhập.
// 3. Quên mật khẩu qua OTP, sau đó tự đăng nhập.
// 4. Phân trang theo vai trò ADMIN / TEACHER / STUDENT.
// 5. Giữ luồng Day23: từ thư viện tài liệu sang Hỏi AI.
//
// LƯU Ý: Phân quyền ở đây chỉ phục vụ giao diện.
// Mọi API được bảo vệ phải xác thực JWT ở backend.
// ======================================================

// [01] Kiểu dữ liệu từ API đăng nhập.
interface User {
  user_id: number;
  full_name: string;
  email: string;
  role: string;
}

interface LoginResponse {
  success: boolean;
  message?: string;
  data?: {
    token: string;
    user: User;
  };
}

interface AuthSession {
  token: string;
  user: User;
}

type AuthMode = "login" | "register" | "forgot";
const SESSION_KEY = "kdocument_session";

// [02] Đọc phiên trong tab hiện tại.
// Chỉ kiểm tra định dạng; JWT thật được backend kiểm tra.
function loadSession(): AuthSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;

    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;

    const saved = value as Partial<AuthSession>;
    if (
      typeof saved.token !== "string" ||
      !saved.token ||
      !saved.user ||
      typeof saved.user.user_id !== "number" ||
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

export default function App() {
  // [03] Phiên đăng nhập và trang đang mở.
  const [session, setSession] = useState<AuthSession | null>(loadSession);
  const [activePage, setActivePage] = useState<AppPage>("dashboard");

  // Day23: ID tài liệu được chọn từ thư viện để hỏi AI.
  const [aiInitialDocumentId, setAiInitialDocumentId] =
    useState<number | null>(null);

  // Day24: Ba giao diện xác thực và thông báo dùng chung.
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [authNotice, setAuthNotice] = useState("");

  // Trạng thái form đăng nhập.
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // [04] Dùng chung một luồng đăng nhập cho cả 3 tình huống:
  // - Người dùng đăng nhập bằng form.
  // - Đăng ký xong và OTP hợp lệ.
  // - Đặt lại mật khẩu xong.
  // Backend /auth/login cấp JWT mới, có authVersion mới.
  const signIn = async (loginEmail: string, loginPassword: string) => {
    const response = await apiRequest<LoginResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: loginEmail.trim().toLowerCase(),
        password: loginPassword,
      }),
    });

    if (!response.success || !response.data?.token || !response.data?.user) {
      throw new Error(response.message || "Phản hồi đăng nhập không hợp lệ.");
    }

    const nextSession: AuthSession = {
      token: response.data.token,
      user: response.data.user,
    };

    sessionStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
    setSession(nextSession);
    setActivePage("dashboard");
    setAiInitialDocumentId(null);

    // Dọn dữ liệu xác thực còn lại trên giao diện.
    setAuthMode("login");
    setAuthNotice("");
    setEmail("");
    setPassword("");
    setShowPassword(false);
    setError("");
  };

  // [05] Đăng nhập từ form thông thường.
  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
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
          : "Đăng nhập thất bại. Vui lòng thử lại."
      );
    } finally {
      setLoading(false);
    }
  };

  // [06] Tự đăng nhập sau đăng ký hoặc reset mật khẩu.
  // Nếu API đăng nhập thất bại thì tài khoản vẫn đã được
  // tạo/đổi mật khẩu ở backend. Quay lại login thủ công;
  // tuyệt đối không yêu cầu xác minh OTP lần nữa.
  const handleAutoLogin = async (
    accountEmail: string,
    accountPassword: string,
    fallbackMessage: string
  ) => {
    try {
      await signIn(accountEmail, accountPassword);
    } catch {
      setSession(null);
      setAuthMode("login");
      setEmail(accountEmail);
      setPassword("");
      setShowPassword(false);
      setError("");
      setAuthNotice(fallbackMessage);
    }
  };

  // [07] Chuyển giữa login, register, forgot.
  const switchAuth = (mode: AuthMode) => {
    setAuthMode(mode);
    setError("");
    setAuthNotice("");
    setPassword("");
    setShowPassword(false);
  };

  // [08] Đăng xuất và xóa thông tin phiên khỏi trình duyệt.
  const handleLogout = () => {
    sessionStorage.removeItem(SESSION_KEY);
    setSession(null);
    setActivePage("dashboard");
    setAiInitialDocumentId(null);
    setEmail("");
    switchAuth("login");
  };

  // [09] Phân quyền hiển thị các trang.
  const role = session?.user.role;
  const canUseAi = role === "STUDENT" || role === "TEACHER";
  const canManageDocuments = role === "TEACHER" || role === "ADMIN";
  const canManageCourseMaterials = role === "TEACHER";
  const canBrowseStudentLibrary = role === "STUDENT";
  const canManageUsers = role === "ADMIN";

  const isPageAllowed = (page: AppPage): boolean => {
    if (page === "admin-users") return canManageUsers;
    if (page === "ai") return canUseAi;
    if (page === "documents" || page === "review") return canManageDocuments;
    if (page === "course-materials") return canManageCourseMaterials;
    if (page === "student-library") return canBrowseStudentLibrary;
    return true;
  };

  const handleNavigate = (page: AppPage) => {
    if (!isPageAllowed(page)) return;

    // Vào AI bằng sidebar: bỏ tài liệu đã chọn từ thư viện.
    if (page === "ai") setAiInitialDocumentId(null);
    setActivePage(page);
  };

  // [10] Đã đăng nhập: render dashboard/trang theo role.
  if (session) {
    const { token, user } = session;
    const currentPage: AppPage = isPageAllowed(activePage)
      ? activePage
      : "dashboard";

    return (
      <AppLayout
        user={user}
        activePage={currentPage}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
      >
        {currentPage === "admin-users" && canManageUsers ? (
          <AdminUsersPage token={token} />
        ) : currentPage === "ai" && canUseAi ? (
          <RagChat
            token={token}
            initialDocumentId={aiInitialDocumentId}
          />
        ) : currentPage === "subjects" ? (
          <SubjectsPage token={token} role={user.role} />
        ) : currentPage === "student-library" && canBrowseStudentLibrary ? (
          <StudentLibraryPage
            token={token}
            role={user.role}
            onOpenAssistant={(documentId) => {
              // Day23: mở AI đúng tài liệu vừa chọn.
              setAiInitialDocumentId(documentId);
              setActivePage("ai");
            }}
          />
        ) : currentPage === "course-materials" && canManageCourseMaterials ? (
          <CourseMaterialsPage token={token} role={user.role} />
        ) : (currentPage === "documents" || currentPage === "review") &&
          canManageDocuments ? (
          <DocumentsPage
            token={token}
            role={user.role}
            mode={currentPage === "review" ? "review" : "documents"}
          />
        ) : (
          <RoleDashboard user={user} onNavigate={handleNavigate} />
        )}
      </AppLayout>
    );
  }

  // [11] Chưa đăng nhập: logo + một trong ba form.
  return (
    <main className="login-page">
      {/* Cột giới thiệu giữ nguyên thiết kế Day15-Day24. */}
      <section className="login-intro">
        <div className="brand brand-light">
          <span className="brand-mark">K</span>
          <span>Kdocument</span>
        </div>

        <div className="intro-content">
          <span className="intro-label">LEARNING MANAGEMENT SYSTEM</span>

          <h1>
            Học tập thông minh.
            <br />
            Kiến thức trong tầm tay.
          </h1>

          <p>
            Quản lý tài liệu môn học, tìm kiếm kiến thức và học tập hiệu quả
            với trợ lý AI.
          </p>

          <div className="intro-feature">
            <span className="feature-symbol">✦</span>
            <span>
              Trợ lý AI hỏi đáp theo tài liệu với trích dẫn nguồn rõ ràng.
            </span>
          </div>
        </div>

        <p className="intro-footer">Kdocument · Hệ thống quản lý học tập</p>
      </section>

      {/* Cột xác thực: ba form tách biệt, không lồng vào nhau. */}
      <section className="login-panel">
        <div className="login-form-wrapper">
          <div className="mobile-brand">
            <span className="brand-mark">K</span>
            <strong>Kdocument</strong>
          </div>

          {authMode === "register" ? (
            // [11.1] Đăng ký -> OTP -> tạo STUDENT -> tự đăng nhập.
            <RegisterForm
              onSuccess={(newEmail, newPassword) =>
                handleAutoLogin(
                  newEmail,
                  newPassword,
                  "Đăng ký thành công nhưng chưa thể tự đăng nhập. " +
                    "Vui lòng nhập mật khẩu để tiếp tục."
                )
              }
              onBack={() => switchAuth("login")}
            />
          ) : authMode === "forgot" ? (
            // [11.2] Quên mật khẩu -> OTP -> đổi mật khẩu -> tự đăng nhập.
            <ForgotPasswordForm
              onSuccess={(resetEmail, newPassword) =>
                handleAutoLogin(
                  resetEmail,
                  newPassword,
                  "Mật khẩu đã được đổi thành công nhưng chưa thể tự đăng nhập. " +
                    "Vui lòng nhập mật khẩu mới để tiếp tục."
                )
              }
              onBack={() => switchAuth("login")}
            />
          ) : (
            // [11.3] Form đăng nhập bình thường.
            <>
              <span className="eyebrow">CHÀO MỪNG TRỞ LẠI</span>
              <h2>Đăng nhập</h2>
              <p className="form-description">
                Sử dụng tài khoản Kdocument để tiếp tục.
              </p>

              {/* Báo thành công khi cần đăng nhập thủ công. */}
              {authNotice && (
                <div className="auth-success-notice" role="status">
                  <span className="material-symbols-outlined">check_circle</span>
                  <span>{authNotice}</span>
                </div>
              )}

              <form onSubmit={handleLogin}>
                <div className="form-field">
                  <label htmlFor="email">Địa chỉ email</label>
                  <input
                    id="email"
                    type="email"
                    placeholder="Nhập email của bạn"
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="password">Mật khẩu</label>
                  <div className="password-field">
                    <input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      placeholder="Nhập mật khẩu"
                      autoComplete="current-password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      required
                    />
                    <button
                      type="button"
                      className="password-toggle"
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                    >
                      {showPassword ? "Ẩn" : "Hiện"}
                    </button>
                  </div>
                </div>

                {/* Nút quên mật khẩu nằm dưới ô mật khẩu. */}
                <div style={{ textAlign: "right", marginTop: 8, marginBottom: 18 }}>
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

                <button type="submit" className="login-button" disabled={loading}>
                  {loading ? "Đang đăng nhập..." : "Đăng nhập"}
                </button>
              </form>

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
