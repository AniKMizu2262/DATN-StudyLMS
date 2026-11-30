
import {
  useState,
  type FormEvent,
} from "react";

import { apiRequest } from "../services/api";

// ======================================================
// KDOCUMENT - DAY24
// REGISTER FORM + EMAIL OTP
//
// Giai đoạn 1: Nhập thông tin đăng ký
// Giai đoạn 2: Xác minh OTP qua email
//
// Sau khi xác minh thành công:
// App.tsx tự đăng nhập bằng API /auth/login.
// ======================================================

interface Props {
  onSuccess: (
    email: string,
    password: string
  ) => Promise<void>;

  onBack: () => void;
}

interface ApiResponse {
  success: boolean;
  message?: string;
}

type RegisterStep = "details" | "otp";

export default function RegisterForm({
  onSuccess,
  onBack,
}: Props) {
  // ====================================================
  // [01] STATE
  // ====================================================

  const [step, setStep] =
    useState<RegisterStep>("details");

  const [fullName, setFullName] =
    useState("");

  const [email, setEmail] =
    useState("");

  const [password, setPassword] =
    useState("");

  const [
    confirmPassword,
    setConfirmPassword,
  ] = useState("");

  const [otp, setOtp] = useState("");

  const [
    showPassword,
    setShowPassword,
  ] = useState(false);

  const [loading, setLoading] =
    useState(false);

  const [error, setError] =
    useState("");

  const [notice, setNotice] =
    useState("");

  // ====================================================
  // [02] GỬI OTP
  // ====================================================

  const sendOtp = async (
    event?: FormEvent<HTMLFormElement>
  ) => {
    event?.preventDefault();

    if (loading) return;

    setError("");
    setNotice("");

    if (
      fullName.trim().length < 2 ||
      fullName.trim().length > 100
    ) {
      setError(
        "Họ tên phải từ 2 đến 100 ký tự."
      );
      return;
    }

    if (password.length < 8) {
      setError(
        "Mật khẩu phải có ít nhất 8 ký tự."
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
          "/auth/register",
          {
            method: "POST",
            body: JSON.stringify({
              full_name: fullName.trim(),
              email:
                email.trim().toLowerCase(),
              password,
            }),
          }
        );

      if (!result.success) {
        throw new Error(
          result.message ||
            "Không gửi được OTP."
        );
      }

      setStep("otp");
      setOtp("");

      setNotice(
        "Đã gửi mã OTP đến email. " +
        "Mã có hiệu lực trong 10 phút."
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không gửi được OTP."
      );
    } finally {
      setLoading(false);
    }
  };

  // ====================================================
  // [03] XÁC MINH OTP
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
        await apiRequest<ApiResponse>(
          "/auth/register/verify",
          {
            method: "POST",
            body: JSON.stringify({
              email:
                email.trim().toLowerCase(),
              otp,
            }),
          }
        );

      if (!result.success) {
        throw new Error(
          result.message ||
            "Xác minh OTP thất bại."
        );
      }

      // Tài khoản đã được tạo.
      // Truyền email và mật khẩu trực tiếp
      // cho App để tự đăng nhập.
      //
      // KHÔNG lưu mật khẩu trong
      // localStorage hoặc sessionStorage.
      await onSuccess(
        email.trim().toLowerCase(),
        password
      );

      // Không giữ thông tin nhạy cảm.
      setPassword("");
      setConfirmPassword("");
      setOtp("");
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
  // [04] SỬA THÔNG TIN
  // ====================================================

  const backToDetails = () => {
    if (loading) return;

    setStep("details");
    setOtp("");
    setError("");
    setNotice("");
  };

  // ====================================================
  // [05] GIAO DIỆN
  // ====================================================

  return (
    <>
      <span className="eyebrow">
        BẮT ĐẦU CÙNG KDOCUMENT
      </span>

      <h2>
        {step === "details"
          ? "Đăng ký tài khoản"
          : "Xác minh email"}
      </h2>

      <p className="form-description">
        {step === "details"
          ? "Tạo tài khoản sinh viên để học tập với Kdocument."
          : "Nhập mã xác minh đã được gửi đến email của bạn."}
      </p>

      {/* THÔNG BÁO */}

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

      {error && (
        <div
          className="form-error"
          role="alert"
          style={{ marginBottom: 18 }}
        >
          {error}
        </div>
      )}

      {/* ============================================== */}
      {/* GIAI ĐOẠN 1: NHẬP THÔNG TIN */}
      {/* ============================================== */}

      {step === "details" ? (
        <form
          onSubmit={(event) =>
            void sendOtp(event)
          }
        >
          <div className="form-field">
            <label htmlFor="register-name">
              Họ và tên
            </label>

            <input
              id="register-name"
              type="text"
              value={fullName}
              maxLength={100}
              minLength={2}
              autoComplete="name"
              placeholder="Nguyễn Văn A"
              onChange={(event) =>
                setFullName(
                  event.target.value
                )
              }
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor="register-email">
              Địa chỉ email
            </label>

            <input
              id="register-email"
              type="email"
              value={email}
              maxLength={254}
              autoComplete="email"
              placeholder="email@example.com"
              onChange={(event) =>
                setEmail(
                  event.target.value
                )
              }
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor="register-password">
              Mật khẩu
            </label>

            <div className="password-field">
              <input
                id="register-password"
                type={
                  showPassword
                    ? "text"
                    : "password"
                }
                value={password}
                minLength={8}
                autoComplete="new-password"
                placeholder="Ít nhất 8 ký tự"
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
            <label htmlFor="register-confirm">
              Xác nhận mật khẩu
            </label>

            <input
              id="register-confirm"
              type={
                showPassword
                  ? "text"
                  : "password"
              }
              value={confirmPassword}
              minLength={8}
              autoComplete="new-password"
              placeholder="Nhập lại mật khẩu"
              onChange={(event) =>
                setConfirmPassword(
                  event.target.value
                )
              }
              required
            />
          </div>

          <button
            type="submit"
            className="login-button"
            disabled={loading}
          >
            {loading
              ? "Đang gửi OTP..."
              : "Gửi mã xác minh"}
          </button>
        </form>
      ) : (
        /* ============================================ */
        /* GIAI ĐOẠN 2: NHẬP OTP */
        /* ============================================ */

        <form
          onSubmit={(event) =>
            void verifyOtp(event)
          }
        >
          <div
            style={{
              padding: "12px 14px",
              background: "#f7f3ff",
              borderRadius: 10,
              color: "#5f438a",
              fontSize: 12,
              marginBottom: 20,
              overflowWrap: "anywhere",
            }}
          >
            Mã đã gửi tới:
            <br />
            <strong>{email}</strong>
          </div>

          <div className="form-field">
            <label htmlFor="register-otp">
              Mã OTP gồm 6 chữ số
            </label>

            <input
              id="register-otp"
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
                letterSpacing: 5,
                fontWeight: 700,
                fontSize: 20,
              }}
              required
            />
          </div>

          <button
            type="submit"
            className="login-button"
            disabled={
              loading ||
              otp.length !== 6
            }
          >
            {loading
              ? "Đang xác minh..."
              : "Xác minh & vào Kdocument"}
          </button>

          <div
            style={{
              display: "flex",
              justifyContent:
                "space-between",
              gap: 10,
              flexWrap: "wrap",
              marginTop: 18,
            }}
          >
            <button
              type="button"
              disabled={loading}
              onClick={backToDetails}
              style={{
                border: 0,
                background: "transparent",
                color: "#7957bd",
                fontWeight: 650,
                cursor: "pointer",
              }}
            >
              Sửa thông tin
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() =>
                void sendOtp()
              }
              style={{
                border: 0,
                background: "transparent",
                color: "#7957bd",
                fontWeight: 650,
                cursor: "pointer",
              }}
            >
              Gửi lại OTP
            </button>
          </div>
        </form>
      )}

      <p
        className="login-note"
        style={{ marginTop: 22 }}
      >
        Đã có tài khoản?{" "}

        <button
          type="button"
          onClick={onBack}
          disabled={loading}
          style={{
            border: "none",
            background: "transparent",
            color: "#7957bd",
            font: "inherit",
            fontWeight: 700,
            cursor: "pointer",
            textDecoration: "underline",
          }}
        >
          Quay lại đăng nhập
        </button>
      </p>
    </>
  );
}
