
import {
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
import CourseMaterialsPage from "./pages/CourseMaterialsPage";
import RagChat from "./components/RagChat";

import "./App.css";

// ======================================================
// KDOCUMENT - DAY22
// AUTHENTICATION + ROLE NAVIGATION
// ======================================================

interface User {
  user_id: number;
  full_name: string;
  email: string;
  role: string;
}

interface LoginResponse {
  success: boolean;
  message: string;
  data: {
    token: string;
    user: User;
  };
}

interface AuthSession {
  token: string;
  user: User;
}

const SESSION_KEY = "kdocument_session";

// ======================================================
// ĐỌC PHIÊN ĐĂNG NHẬP
// ======================================================

const loadSession = (): AuthSession | null => {
  try {
    const saved =
      sessionStorage.getItem(SESSION_KEY);

    if (!saved) {
      return null;
    }

    const parsed: unknown = JSON.parse(saved);

    if (
      !parsed ||
      typeof parsed !== "object" ||
      !("token" in parsed) ||
      !("user" in parsed)
    ) {
      return null;
    }

    const session = parsed as AuthSession;

    if (
      typeof session.token !== "string" ||
      !session.token ||
      typeof session.user?.email !== "string" ||
      typeof session.user?.role !== "string"
    ) {
      return null;
    }

    return session;
  } catch {
    return null;
  }
};

// ======================================================
// APP COMPONENT
// ======================================================

export default function App() {
  // SESSION
  const [session, setSession] =
    useState<AuthSession | null>(loadSession);

  // NAVIGATION
  const [activePage, setActivePage] =
    useState<AppPage>("dashboard");

  // LOGIN FORM
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] =
    useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // ====================================================
  // ĐĂNG NHẬP
  // ====================================================

  const handleLogin = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (loading) return;

    setLoading(true);
    setError("");

    try {
      const response =
        await apiRequest<LoginResponse>(
          "/auth/login",
          {
            method: "POST",
            body: JSON.stringify({
              email: email.trim(),
              password,
            }),
          }
        );

      if (
        !response.success ||
        !response.data?.token ||
        !response.data?.user
      ) {
        throw new Error(
          "Phản hồi đăng nhập không hợp lệ"
        );
      }

      const nextSession: AuthSession = {
        token: response.data.token,
        user: response.data.user,
      };

      sessionStorage.setItem(
        SESSION_KEY,
        JSON.stringify(nextSession)
      );

      setSession(nextSession);
      setActivePage("dashboard");

      setPassword("");
      setShowPassword(false);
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

  // ====================================================
  // ĐĂNG XUẤT
  // ====================================================

  const handleLogout = () => {
    sessionStorage.removeItem(SESSION_KEY);

    setSession(null);
    setActivePage("dashboard");

    setEmail("");
    setPassword("");
    setShowPassword(false);
    setError("");
  };

  // ====================================================
  // QUYỀN TRUY CẬP GIAO DIỆN
  // ====================================================

  const canUseAi =
    session?.user.role === "STUDENT" ||
    session?.user.role === "TEACHER";

  const canManageDocuments =
    session?.user.role === "TEACHER" ||
    session?.user.role === "ADMIN";

  const canManageCourseMaterials =
    session?.user.role === "TEACHER";

  // ====================================================
  // ĐIỀU HƯỚNG
  // ====================================================

  const handleNavigate = (page: AppPage) => {
    if (
      page === "ai" &&
      !canUseAi
    ) {
      return;
    }

    if (
      (
        page === "documents" ||
        page === "review"
      ) &&
      !canManageDocuments
    ) {
      return;
    }

    if (
      page === "course-materials" &&
      !canManageCourseMaterials
    ) {
      return;
    }

    setActivePage(page);
  };

  // ====================================================
  // KHI ĐÃ ĐĂNG NHẬP
  // ====================================================

  if (session) {
    const { user, token } = session;

    const currentPage: AppPage =
      (
        activePage === "ai" &&
        !canUseAi
      ) ||
      (
        (
          activePage === "documents" ||
          activePage === "review"
        ) &&
        !canManageDocuments
      ) ||
      (
        activePage === "course-materials" &&
        !canManageCourseMaterials
      )
        ? "dashboard"
        : activePage;

    return (
      <AppLayout
        user={user}
        activePage={currentPage}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
      >
        {/* TRỢ LÝ AI */}

        {currentPage === "ai" &&
        canUseAi ? (
          <RagChat token={token} />

        /* MÔN HỌC */

        ) : currentPage === "subjects" ? (
          <SubjectsPage
            token={token}
            role={user.role}
          />

        /* DAY22 - HỌC LIỆU THEO MÔN */

        ) : currentPage ===
            "course-materials" &&
          canManageCourseMaterials ? (
          <CourseMaterialsPage
            token={token}
            role={user.role}
          />

        /* QUẢN LÝ TÀI LIỆU + KIỂM DUYỆT */

        ) : (
          currentPage === "documents" ||
          currentPage === "review"
        ) &&
          canManageDocuments ? (
          <DocumentsPage
            token={token}
            role={user.role}
            mode={
              currentPage === "review"
                ? "review"
                : "documents"
            }
          />

        /* DASHBOARD */

        ) : (
          <RoleDashboard
            user={user}
            onNavigate={handleNavigate}
          />
        )}
      </AppLayout>
    );
  }

  // ====================================================
  // GIAO DIỆN ĐĂNG NHẬP
  // ====================================================

  return (
    <main className="login-page">
      {/* GIỚI THIỆU KDOCUMENT */}

      <section className="login-intro">
        <div className="brand brand-light">
          <span className="brand-mark">
            K
          </span>

          <span>
            Kdocument
          </span>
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
            Quản lý tài liệu môn học, tìm kiếm
            kiến thức và học tập hiệu quả
            với trợ lý AI.
          </p>

          <div className="intro-feature">
            <span className="feature-symbol">
              ✦
            </span>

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

      {/* FORM ĐĂNG NHẬP */}

      <section className="login-panel">
        <div className="login-form-wrapper">
          <div className="mobile-brand">
            <span className="brand-mark">
              K
            </span>

            <strong>
              Kdocument
            </strong>
          </div>

          <span className="eyebrow">
            CHÀO MỪNG TRỞ LẠI
          </span>

          <h2>
            Đăng nhập
          </h2>

          <p className="form-description">
            Sử dụng tài khoản Kdocument
            để tiếp tục.
          </p>

          <form onSubmit={handleLogin}>
            {/* EMAIL */}

            <div className="form-field">
              <label htmlFor="email">
                Địa chỉ email
              </label>

              <input
                id="email"
                type="email"
                placeholder="Nhập email của bạn"
                autoComplete="email"
                value={email}
                onChange={(event) =>
                  setEmail(event.target.value)
                }
                required
              />
            </div>

            {/* MẬT KHẨU */}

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
                  placeholder="Nhập mật khẩu"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) =>
                    setPassword(
                      event.target.value
                    )
                  }
                  required
                />

                <button
                  type="button"
                  className="password-toggle"
                  onClick={() =>
                    setShowPassword(
                      (current) => !current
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

            {/* LỖI ĐĂNG NHẬP */}

            {error && (
              <div
                className="form-error"
                role="alert"
              >
                {error}
              </div>
            )}

            {/* NÚT ĐĂNG NHẬP */}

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

          <p className="login-note">
            Chức năng đăng ký và xác minh
            email bằng OTP sẽ được bổ sung sau.
          </p>
        </div>
      </section>
    </main>
  );
}
