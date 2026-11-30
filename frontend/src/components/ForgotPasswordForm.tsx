
import {
  useState,
  type FormEvent,
} from "react";

import { apiRequest } from "../services/api";

// ======================================================
// KDOCUMENT - DAY24 | QUÊN MẬT KHẨU
//
// Bước 1: Nhập email -> gửi OTP.
// Bước 2: Nhập OTP -> nhận reset_token.
// Bước 3: Đặt mật khẩu mới -> tự đăng nhập.
//
// Không lưu OTP, mật khẩu hoặc reset_token
// trong localStorage/sessionStorage.
// ======================================================

type Step = "email" | "otp" | "password";

interface ApiResponse<T = undefined> {
  success: boolean;
  message?: string;
  data?: T;
}

interface Props {
  onBack: () => void;

  onSuccess: (
    email: string,
    newPassword: string
  ) => Promise<void>;
}

const accentButtonStyle = {
  border: "none",
  background: "transparent",
  color: "#7957bd",
  font: "inherit",
  fontWeight: 700,
  cursor: "pointer",
  textDecoration: "underline" as const,
  padding: 2,
};

export default function ForgotPasswordForm({
  onBack,
  onSuccess,
}: Props) {
  // ====================================================
  // [01] STATE CỦA FORM
  // ====================================================

  const [step, setStep] =
    useState<Step>("email");

  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");

  const [resetToken, setResetToken] =
    useState("");

  const [password, setPassword] =
    useState("");

  const [confirmPassword, setConfirmPassword] =
    useState("");

  const [showPassword, setShowPassword] =
    useState(false);

  const [loading, setLoading] =
    useState(false);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // ====================================================
  // [02] GỬI OTP ĐẾN EMAIL
  // ====================================================

  const sendOtp = async (
    event?: FormEvent<HTMLFormElement>
  ) => {
    event?.preventDefault();

    if (loading) return;

    setError("");
    setNotice("");
    setLoading(true);

    try {
      const result =
        await apiRequest<ApiResponse>(
          "/auth/password/forgot",
          {
            method: "POST",
            body: JSON.stringify({
              email: email.trim().toLowerCase(),
            }),
          }
        );

      if (!result.success) {
        throw new Error(
          result.message ||
            "Không gửi được yêu cầu."
        );
      }

      setStep("otp");
      setOtp("");
      setResetToken("");

      setNotice(
        result.message ||
          "Nếu email hợp lệ, mã OTP sẽ được gửi."
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể gửi OTP."
      );
    } finally {
      setLoading(false);
    }
  };

  // ====================================================
  // [03] XÁC MINH OTP
  //
  // Nếu OTP đúng, backend trả reset_token.
  // Token được giữ tạm trong React state.
  // ====================================================

  const verifyOtp = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (loading) return;

    setError("");
    setNotice("");

    if (!/^\d{6}$/.test(otp)) {
      setError(
        "Vui lòng nhập đủ 6 chữ số OTP."
      );
      return;
    }

    setLoading(true);

    try {
      const result =
        await apiRequest<
          ApiResponse<{ reset_token: string }>
        >(
          "/auth/password/verify",
          {
            method: "POST",
            body: JSON.stringify({
              email: email.trim().toLowerCase(),
              otp,
            }),
          }
        );

      if (
        !result.success ||
        !result.data?.reset_token
      ) {
        throw new Error(
          result.message ||
            "Xác minh OTP thất bại."
        );
      }

      setResetToken(
        result.data.reset_token
      );

      setOtp("");
      setStep("password");

      setNotice(
        "Email đã được xác minh. Hãy đặt mật khẩu mới."
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể xác minh OTP."
      );
    } finally {
      setLoading(false);
    }
  };

  // ====================================================
  // [04] ĐẶT MẬT KHẨU MỚI
  //
  // Backend:
  // - Kiểm tra reset_token.
  // - Lưu password_hash.
  // - Thu hồi JWT cũ.
  // - Gửi email thông báo bảo mật.
  //
  // Frontend:
  // - Tự đăng nhập bằng mật khẩu mới.
  // ====================================================

  const resetPassword = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (loading) return;

    setError("");

    if (password.length < 8) {
      setError(
        "Mật khẩu mới phải có ít nhất 8 ký tự."
      );
      return;
    }

    if (password !== confirmPassword) {
      setError(
        "Hai mật khẩu không trùng nhau."
      );
      return;
    }

    setLoading(true);

    try {
      const result =
        await apiRequest<ApiResponse>(
          "/auth/password/reset",
          {
            method: "POST",
            body: JSON.stringify({
              email: email.trim().toLowerCase(),
              reset_token: resetToken,
              new_password: password,
            }),
          }
        );

      if (!result.success) {
        throw new Error(
          result.message ||
            "Đặt lại mật khẩu thất bại."
        );
      }

      // Đã đổi mật khẩu thành công trong MySQL.
      // App.tsx sẽ thử đăng nhập bằng mật khẩu mới.
      await onSuccess(
        email.trim().toLowerCase(),
        password
      );

      // Không giữ dữ liệu nhạy cảm.
      setPassword("");
      setConfirmPassword("");
      setResetToken("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể đặt lại mật khẩu."
      );
    } finally {
      setLoading(false);
    }
  };

  // ====================================================
  // [05] QUAY VỀ SỬA EMAIL
  // ====================================================

  const changeEmail = () => {
    if (loading) return;

    setStep("email");
    setOtp("");
    setResetToken("");
    setPassword("");
    setConfirmPassword("");
    setError("");
    setNotice("");
  };

  // ====================================================
  // [06] GIAO DIỆN
  // ====================================================

  return (
    <>
      <span className="eyebrow">
        BẢO MẬT TÀI KHOẢN KDOCUMENT
      </span>

      <h2>
        {step === "email"
          ? "Quên mật khẩu"
          : step === "otp"
          ? "Xác minh email"
          : "Đặt mật khẩu mới"}
      </h2>

      <p className="form-description">
        {step === "email"
          ? "Nhập email tài khoản để nhận mã đặt lại mật khẩu."
          : step === "otp"
          ? "Nhập mã OTP gồm 6 chữ số đã gửi tới email của bạn."
          : "Tạo mật khẩu mới để tiếp tục sử dụng Kdocument."}
      </p>

      {/* THÔNG BÁO THÀNH CÔNG */}

      {notice && (
        <div
          className="auth-success-notice"
          role="status"
        >
          <span className="material-symbols-outlined">
            check_circle
          </span>

          <span>{notice}</span>
        </div>
      )}

      {/* THÔNG BÁO LỖI */}

      {error && (
        <div
          className="form-error"
          role="alert"
          style={{ marginBottom: 16 }}
        >
          {error}
        </div>
      )}

      {/* ============================================== */}
      {/* BƯỚC 1 - NHẬP EMAIL */}
      {/* ============================================== */}

      {step === "email" && (
        <form
          onSubmit={(event) =>
            void sendOtp(event)
          }
        >
          <div className="form-field">
            <label htmlFor="forgot-email">
              Địa chỉ email
            </label>

            <input
              id="forgot-email"
              type="email"
              autoComplete="email"
              maxLength={254}
              placeholder="email@gmail.com"
              value={email}
              onChange={(event) =>
                setEmail(event.target.value)
              }
              required
            />
          </div>

          <button
            className="login-button"
            type="submit"
            disabled={loading}
          >
            {loading
              ? "Đang gửi mã..."
              : "Gửi mã xác minh"}
          </button>
        </form>
      )}

      {/* ============================================== */}
      {/* BƯỚC 2 - NHẬP OTP */}
      {/* ============================================== */}

      {step === "otp" && (
        <form
          onSubmit={(event) =>
            void verifyOtp(event)
          }
        >
          <p
            className="login-note"
            style={{
              marginBottom: 16,
              overflowWrap: "anywhere",
            }}
          >
            Email: <strong>{email}</strong>
          </p>

          <div className="form-field">
            <label htmlFor="forgot-otp">
              Mã OTP
            </label>

            <input
              id="forgot-otp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              placeholder="000000"
              value={otp}
              onChange={(event) =>
                setOtp(
                  event.target.value
                    .replace(/\D/g, "")
                    .slice(0, 6)
                )
              }
              style={{
                textAlign: "center",
                fontSize: 20,
                letterSpacing: 6,
                fontWeight: 700,
              }}
              required
            />
          </div>

          <button
            className="login-button"
            type="submit"
            disabled={
              loading ||
              otp.length !== 6
            }
          >
            {loading
              ? "Đang xác minh..."
              : "Xác minh OTP"}
          </button>

          <div
            style={{
              display: "flex",
              justifyContent:
                "space-between",
              gap: 12,
              marginTop: 18,
            }}
          >
            <button
              type="button"
              style={accentButtonStyle}
              disabled={loading}
              onClick={changeEmail}
            >
              Sửa email
            </button>

            <button
              type="button"
              style={accentButtonStyle}
              disabled={loading}
              onClick={() =>
                void sendOtp()
              }
            >
              Gửi lại mã
            </button>
          </div>
        </form>
      )}

      {/* ============================================== */}
      {/* BƯỚC 3 - ĐẶT MẬT KHẨU MỚI */}
      {/* ============================================== */}

      {step === "password" && (
        <form
          onSubmit={(event) =>
            void resetPassword(event)
          }
        >
          <div className="form-field">
            <label htmlFor="new-password">
              Mật khẩu mới
            </label>

            <div className="password-field">
              <input
                id="new-password"
                type={
                  showPassword
                    ? "text"
                    : "password"
                }
                autoComplete="new-password"
                minLength={8}
                placeholder="Ít nhất 8 ký tự"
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
                    (value) => !value
                  )
                }
              >
                {showPassword
                  ? "Ẩn"
                  : "Hiện"}
              </button>
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="confirm-new-password">
              Xác nhận mật khẩu
            </label>

            <input
              id="confirm-new-password"
              type={
                showPassword
                  ? "text"
                  : "password"
              }
              autoComplete="new-password"
              minLength={8}
              placeholder="Nhập lại mật khẩu mới"
              value={confirmPassword}
              onChange={(event) =>
                setConfirmPassword(
                  event.target.value
                )
              }
              required
            />
          </div>

          <button
            className="login-button"
            type="submit"
            disabled={loading}
          >
            {loading
              ? "Đang cập nhật..."
              : "Đặt lại mật khẩu & vào Kdocument"}
          </button>
        </form>
      )}

      {/* QUAY LẠI ĐĂNG NHẬP */}

      <p
        className="login-note"
        style={{ marginTop: 20 }}
      >
        <button
          type="button"
          style={accentButtonStyle}
          disabled={loading}
          onClick={onBack}
        >
          Quay lại đăng nhập
        </button>
      </p>
    </>
  );
}
