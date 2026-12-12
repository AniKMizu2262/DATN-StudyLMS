import { confirmAction } from "../components/confirmAction";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";

import { apiRequest } from "../services/api";
import "./AccountSettingsPage.css";

// ======================================================
// KDOCUMENT | DAY25 - CÀI ĐẶT TÀI KHOẢN
//
// [01] Ảnh đại diện và chỉnh tên hiển thị.
// [02] Email đăng nhập chỉ đọc, không cho đổi.
// [03] Đổi mật khẩu bằng mật khẩu hiện tại.
// [04] STUDENT gửi yêu cầu TEACHER và xem lịch sử.
// ======================================================

type Status = "PENDING" | "APPROVED" | "REJECTED";
type Role = "STUDENT" | "TEACHER" | "ADMIN";

interface User {
  user_id: number;
  full_name: string;
  email: string;
  role: string;
}

interface Verification {
  request_id: number;
  lecturer_code: string;
  department: string;
  status: Status;
  review_note: string | null;
  created_at: string;
}

interface ApiResponse<T = undefined> {
  success: boolean;
  message?: string;
  data?: T;
}

interface Props {
  token: string;
  user: User;
  avatarSrc: string | null;
  onAvatarChanged: (src: string | null) => void;
  onNameChanged: (fullName: string) => void;
  onPasswordChanged: (emailSent: boolean) => void;
  onLogout: () => void;
}

const roleLabels: Record<Role, string> = {
  STUDENT: "Sinh viên",
  TEACHER: "Giảng viên",
  ADMIN: "Quản trị viên",
};

const statusLabels: Record<Status, string> = {
  PENDING: "Đang chờ duyệt",
  APPROVED: "Đã phê duyệt",
  REJECTED: "Đã từ chối",
};

function formatDate(value: string) {
  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
      });
}

// ======================================================
// [01] COMPONENT CHÍNH
// ======================================================

export default function AccountSettingsPage({
  token,
  user,
  avatarSrc,
  onAvatarChanged,
  onNameChanged,
  onPasswordChanged,
  onLogout,
}: Props) {
  const isStudent = user.role === "STUDENT";

  const fileInputRef = useRef<HTMLInputElement>(null);

  const initial =
    user.full_name.trim().charAt(0).toUpperCase() || "U";

  // ====================================================
  // [02] TÊN HIỂN THỊ
  //
  // API PATCH /api/profile/name
  // Chỉ thay đổi full_name, không sửa email.
  // ====================================================

  const [fullName, setFullName] = useState(
    user.full_name
  );

  const [nameBusy, setNameBusy] = useState(false);
  const [nameError, setNameError] = useState("");
  const [nameNotice, setNameNotice] = useState("");

  useEffect(() => {
    setFullName(user.full_name);
  }, [user.full_name]);

  const saveName = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (nameBusy) return;

    const cleaned = fullName
      .trim()
      .replace(/\s+/g, " ");

    const length = Array.from(cleaned).length;

    if (length < 2 || length > 100) {
      setNameError(
        "Tên hiển thị phải từ 2 đến 100 ký tự."
      );
      return;
    }

    if (cleaned === user.full_name) {
      setNameError("");
      setNameNotice("Tên hiển thị không có thay đổi.");
      return;
    }

    setNameBusy(true);
    setNameError("");
    setNameNotice("");

    try {
      const response = await apiRequest<
        ApiResponse<{ full_name: string }>
      >("/profile/name", {
        method: "PATCH",
        token,
        body: JSON.stringify({
          full_name: cleaned,
        }),
      });

      if (
        !response.success ||
        !response.data?.full_name
      ) {
        throw new Error(
          response.message ||
            "Không lưu được tên hiển thị."
        );
      }

      const updatedName = response.data.full_name;

      setFullName(updatedName);
      onNameChanged(updatedName);

      setNameNotice(
        "Tên hiển thị đã cập nhật trên toàn giao diện."
      );
    } catch (err) {
      setNameError(
        err instanceof Error
          ? err.message
          : "Không thể đổi tên."
      );
    } finally {
      setNameBusy(false);
    }
  };

  // ====================================================
  // [03] AVATAR - GIỮ NGUYÊN CHỨC NĂNG DAY25
  // ====================================================

  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState("");
  const [avatarNotice, setAvatarNotice] = useState("");

  const uploadAvatar = async (
    event: ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];

    // Cho phép chọn lại cùng một file.
    event.target.value = "";

    if (!file || avatarBusy) return;

    if (
      !["image/jpeg", "image/png", "image/webp"].includes(
        file.type
      ) ||
      file.size > 2 * 1024 * 1024
    ) {
      setAvatarError(
        "Ảnh phải là JPG/PNG/WebP và không quá 2 MB."
      );
      return;
    }

    setAvatarBusy(true);
    setAvatarError("");
    setAvatarNotice("");

    try {
      const body = new FormData();
      body.append("avatar", file);

      const response = await apiRequest<
        ApiResponse<{ avatar_data_url: string }>
      >("/profile/avatar", {
        method: "PUT",
        token,
        body,
      });

      if (
        !response.success ||
        !response.data?.avatar_data_url
      ) {
        throw new Error(
          response.message ||
            "Không thể lưu ảnh đại diện."
        );
      }

      onAvatarChanged(
        response.data.avatar_data_url
      );

      setAvatarNotice(
        "Ảnh đại diện đã được cập nhật."
      );
    } catch (err) {
      setAvatarError(
        err instanceof Error
          ? err.message
          : "Tải ảnh thất bại."
      );
    } finally {
      setAvatarBusy(false);
    }
  };

  const removeAvatar = async () => {
    if (
      avatarBusy ||
      !avatarSrc ||
      !(await confirmAction("Xóa ảnh đại diện hiện tại?", { title: "Xóa ảnh đại diện", confirmLabel: "Xóa ảnh", tone: "danger" }))
    ) {
      return;
    }

    setAvatarBusy(true);
    setAvatarError("");
    setAvatarNotice("");

    try {
      const response = await apiRequest<ApiResponse>(
        "/profile/avatar",
        {
          method: "DELETE",
          token,
        }
      );

      if (!response.success) {
        throw new Error(
          response.message || "Không xóa được ảnh."
        );
      }

      onAvatarChanged(null);
      setAvatarNotice("Đã xóa ảnh đại diện.");
    } catch (err) {
      setAvatarError(
        err instanceof Error
          ? err.message
          : "Xóa ảnh thất bại."
      );
    } finally {
      setAvatarBusy(false);
    }
  };

  // ====================================================
  // [04] ĐỔI MẬT KHẨU
  //
  // Backend tăng auth_version và thu hồi JWT cũ.
  // App.tsx sẽ chuyển về trang đăng nhập.
  // ====================================================

  const [currentPassword, setCurrentPassword] =
    useState("");

  const [newPassword, setNewPassword] =
    useState("");

  const [confirmPassword, setConfirmPassword] =
    useState("");

  const [showPasswords, setShowPasswords] =
    useState(false);

  const [passwordBusy, setPasswordBusy] =
    useState(false);

  const [passwordError, setPasswordError] =
    useState("");

  const changePassword = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (passwordBusy) return;

    setPasswordError("");

    if (
      newPassword.length < 8 ||
      new TextEncoder().encode(newPassword).length > 72
    ) {
      setPasswordError(
        "Mật khẩu mới phải từ 8 ký tự " +
          "và không quá 72 byte UTF-8."
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError(
        "Xác nhận mật khẩu chưa khớp."
      );
      return;
    }

    if (newPassword === currentPassword) {
      setPasswordError(
        "Mật khẩu mới phải khác mật khẩu cũ."
      );
      return;
    }

    setPasswordBusy(true);

    try {
      const response = await apiRequest<
        ApiResponse<{ notification_sent: boolean }>
      >("/profile/password", {
        method: "PATCH",
        token,
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });

      if (!response.success) {
        throw new Error(
          response.message || "Đổi mật khẩu thất bại."
        );
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");

      onPasswordChanged(
        response.data?.notification_sent === true
      );
    } catch (err) {
      setPasswordError(
        err instanceof Error
          ? err.message
          : "Không thể đổi mật khẩu."
      );
    } finally {
      setPasswordBusy(false);
    }
  };

  // ====================================================
  // [05] XÁC MINH GIẢNG VIÊN - CHỈ STUDENT
  // ====================================================

  const [requests, setRequests] =
    useState<Verification[]>([]);

  const [requestsLoading, setRequestsLoading] =
    useState(isStudent);

  const [requestBusy, setRequestBusy] =
    useState(false);

  const [reloadKey, setReloadKey] =
    useState(0);

  const [requestError, setRequestError] =
    useState("");

  const [requestNotice, setRequestNotice] =
    useState("");

  const [lecturerCode, setLecturerCode] =
    useState("");

  const [department, setDepartment] =
    useState("");

  const [workEmail, setWorkEmail] =
    useState("");

  const [note, setNote] =
    useState("");

  // Chỉ STUDENT gọi API lấy lịch sử.
  useEffect(() => {
    if (!isStudent) {
      setRequests([]);
      setRequestsLoading(false);
      return;
    }

    const controller = new AbortController();

    const load = async () => {
      setRequestsLoading(true);

      try {
        const response = await apiRequest<
          ApiResponse<Verification[]>
        >("/teacher-verifications/my", {
          method: "GET",
          token,
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;

        if (
          !response.success ||
          !Array.isArray(response.data)
        ) {
          throw new Error(
            response.message ||
              "Không tải được lịch sử xét duyệt."
          );
        }

        setRequests(response.data);
        setRequestError("");
      } catch (err) {
        if (!controller.signal.aborted) {
          setRequestError(
            err instanceof Error
              ? err.message
              : "Không tải được hồ sơ."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setRequestsLoading(false);
        }
      }
    };

    void load();

    return () => controller.abort();
  }, [isStudent, token, reloadKey]);

  const latestRequest = requests[0];

  const hasPending = requests.some(
    (item) => item.status === "PENDING"
  );

  const canRequest =
    isStudent &&
    !hasPending &&
    !requestBusy &&
    !requestsLoading;

  const submitRequest = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (!canRequest) return;

    setRequestBusy(true);
    setRequestError("");
    setRequestNotice("");

    try {
      const response = await apiRequest<ApiResponse>(
        "/teacher-verifications",
        {
          method: "POST",
          token,
          body: JSON.stringify({
            lecturer_code: lecturerCode.trim(),
            department: department.trim(),
            work_email: workEmail.trim(),
            note: note.trim(),
          }),
        }
      );

      if (!response.success) {
        throw new Error(
          response.message ||
            "Không gửi được hồ sơ."
        );
      }

      setLecturerCode("");
      setDepartment("");
      setWorkEmail("");
      setNote("");

      setRequestNotice(
        response.message || "Đã gửi hồ sơ chờ duyệt."
      );

      setReloadKey((key) => key + 1);
    } catch (err) {
      setRequestError(
        err instanceof Error
          ? err.message
          : "Gửi hồ sơ thất bại."
      );
    } finally {
      setRequestBusy(false);
    }
  };

  // ====================================================
  // [06] GIAO DIỆN
  // ====================================================

  return (
    <div className="as-page">
      <header className="as-heading">
        <h2>Cài đặt tài khoản</h2>
        <p>
          Quản lý hồ sơ cá nhân, quyền truy cập
          và bảo mật Kdocument.
        </p>
      </header>

      {/* ============================================== */}
      {/* [06.1] HỒ SƠ, AVATAR, TÊN VÀ EMAIL */}
      {/* ============================================== */}

      <section className="as-card">
        <div className="as-section-title">
          <h3>Hồ sơ cá nhân</h3>
          <p>
            Ảnh và tên hiển thị trên sidebar,
            topbar và Dashboard.
          </p>
        </div>

        <div className="as-profile">
          <div
            className="as-profile-avatar"
            aria-label="Ảnh đại diện"
          >
            {avatarSrc ? (
              <img
                src={avatarSrc}
                alt="Ảnh đại diện của bạn"
              />
            ) : (
              initial
            )}
          </div>

          <div className="as-avatar-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="as-file-input"
              aria-label="Chọn ảnh đại diện"
              onChange={(event) =>
                void uploadAvatar(event)
              }
            />

            <div className="as-action-row">
              <button
                type="button"
                className="as-button as-button-primary"
                onClick={() =>
                  fileInputRef.current?.click()
                }
                disabled={avatarBusy}
              >
                <span
                  className="material-symbols-outlined"
                  aria-hidden="true"
                >
                  photo_camera
                </span>
                {avatarBusy
                  ? "Đang tải..."
                  : "Đổi ảnh đại diện"}
              </button>

              {avatarSrc && (
                <button
                  type="button"
                  className="as-button as-button-light"
                  onClick={() =>
                    void removeAvatar()
                  }
                  disabled={avatarBusy}
                >
                  Xóa ảnh
                </button>
              )}
            </div>

            <span className="as-hint">
              JPG / PNG / WebP · tối đa 2 MB · 256 × 256 px
            </span>

            {avatarError && (
              <div
                className="as-alert as-alert-error"
                role="alert"
              >
                {avatarError}
              </div>
            )}

            {avatarNotice && (
              <div
                className="as-alert as-alert-success"
                role="status"
              >
                {avatarNotice}
              </div>
            )}
          </div>
        </div>

        {/* ĐỔI TÊN, EMAIL CHỈ ĐỌC */}

        <form
          className="as-form as-profile-identity"
          onSubmit={(event) =>
            void saveName(event)
          }
        >
          <div className="as-two-columns">
            <label className="as-field">
              Tên hiển thị

              <input
                type="text"
                autoComplete="name"
                minLength={2}
                maxLength={100}
                required
                value={fullName}
                onChange={(event) =>
                  setFullName(event.target.value)
                }
                placeholder="Nhập tên hiển thị"
              />
            </label>

            <label className="as-field">
              Email đăng nhập (không thể thay đổi)

              <input
                type="email"
                value={user.email}
                readOnly
                aria-readonly="true"
                className="as-locked-email"
                title="Email đã xác minh OTP"
              />
            </label>
          </div>

          <div className="as-action-row">
            <button
              type="submit"
              className="as-button as-button-primary"
              disabled={
                nameBusy ||
                fullName.trim() === user.full_name
              }
            >
              {nameBusy
                ? "Đang lưu..."
                : "Lưu tên hiển thị"}
            </button>

            <span className="as-hint">
              Vai trò:{" "}
              {roleLabels[user.role as Role] || user.role}
            </span>
          </div>

          {nameError && (
            <div
              className="as-alert as-alert-error"
              role="alert"
            >
              {nameError}
            </div>
          )}

          {nameNotice && (
            <div
              className="as-alert as-alert-success"
              role="status"
            >
              {nameNotice}
            </div>
          )}

          <p className="as-hint">
            Email dùng để đăng nhập, nhận OTP và thông
            báo bảo mật; không đổi tại đây.
          </p>
        </form>
      </section>

      {/* ============================================== */}
      {/* [06.2] BẢO MẬT TÀI KHOẢN */}
      {/* ============================================== */}

      <section className="as-card">
        <div className="as-section-title">
          <h3>Bảo mật tài khoản</h3>
          <p>
            Nhập mật khẩu đang sử dụng để đặt
            mật khẩu mới.
          </p>
        </div>

        <form
          className="as-form"
          onSubmit={(event) =>
            void changePassword(event)
          }
        >
          <div className="as-two-columns">
            <label className="as-field">
              Mật khẩu hiện tại

              <input
                type={
                  showPasswords ? "text" : "password"
                }
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) =>
                  setCurrentPassword(
                    event.target.value
                  )
                }
                required
                placeholder="Nhập mật khẩu hiện tại"
              />
            </label>

            <label className="as-field">
              Mật khẩu mới

              <input
                type={
                  showPasswords ? "text" : "password"
                }
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) =>
                  setNewPassword(event.target.value)
                }
                required
                minLength={8}
                placeholder="Ít nhất 8 ký tự"
              />
            </label>
          </div>

          <label className="as-field">
            Xác nhận mật khẩu mới

            <input
              type={
                showPasswords ? "text" : "password"
              }
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) =>
                setConfirmPassword(
                  event.target.value
                )
              }
              required
              minLength={8}
              placeholder="Nhập lại mật khẩu mới"
            />
          </label>

          <label className="as-checkbox">
            <input
              type="checkbox"
              checked={showPasswords}
              onChange={(event) =>
                setShowPasswords(
                  event.target.checked
                )
              }
            />
            Hiển thị mật khẩu
          </label>

          {passwordError && (
            <div
              className="as-alert as-alert-error"
              role="alert"
            >
              {passwordError}
            </div>
          )}

          <div className="as-action-row">
            <button
              type="submit"
              className="as-button as-button-primary"
              disabled={passwordBusy}
            >
              <span
                className="material-symbols-outlined"
                aria-hidden="true"
              >
                lock_reset
              </span>
              {passwordBusy
                ? "Đang cập nhật..."
                : "Đổi mật khẩu"}
            </button>
          </div>

          <p className="as-hint">
            Đổi thành công sẽ thu hồi phiên cũ
            và gửi email cảnh báo.
          </p>
        </form>
      </section>

      {/* ============================================== */}
      {/* [06.3] QUYỀN TÀI KHOẢN */}
      {/* ============================================== */}

      {user.role === "TEACHER" && (
        <section className="as-card as-role-card">
          <strong>
            Bạn đang có quyền GIẢNG VIÊN.
          </strong>
          <p>
            Quyền quản lý học liệu giới hạn ở các môn
            được phân công phụ trách.
          </p>
        </section>
      )}

      {user.role === "ADMIN" && (
        <section className="as-card as-role-card">
          <strong>
            Bạn đang có quyền QUẢN TRỊ VIÊN.
          </strong>
          <p>
            Xem yêu cầu giảng viên và lịch sử tại mục{" "}
            <b>Xét duyệt giảng viên</b>.
          </p>
        </section>
      )}

      {/* ============================================== */}
      {/* [06.4] STUDENT - YÊU CẦU QUYỀN GIẢNG VIÊN */}
      {/* ============================================== */}

      {isStudent && (
        <section className="as-card">
          <div className="as-section-title">
            <h3>Yêu cầu quyền giảng viên</h3>
            <p>
              ADMIN đối chiếu thông tin với hồ sơ chính
              thức của nhà trường.
            </p>
          </div>

          {hasPending ? (
            <div className="as-verification-state as-verification-state--pending" role="status">
              <span className="material-symbols-outlined" aria-hidden="true">schedule</span>
              <div>
                <strong>Hồ sơ đang được ADMIN xét duyệt</strong>
                <p>Yêu cầu đã được ghi nhận. Bạn không cần gửi lại trong thời gian chờ kết quả.</p>
                {latestRequest?.status === "PENDING" && (
                  <small>Mã hồ sơ: #{latestRequest.request_id} · Gửi lúc: {formatDate(latestRequest.created_at)}</small>
                )}
              </div>
            </div>
          ) : (
            <>
              {latestRequest?.status === "REJECTED" && (
                <div className="as-verification-state as-verification-state--rejected" role="status">
                  <span className="material-symbols-outlined" aria-hidden="true">info</span>
                  <div>
                    <strong>Yêu cầu trước đó chưa được chấp thuận</strong>
                    <p>Bạn có thể cập nhật thông tin bên dưới và gửi lại để ADMIN đối chiếu.</p>
                  </div>
                </div>
              )}

              {requestNotice && (
                <div className="as-alert as-alert-success" role="status">
                  {requestNotice}
                </div>
              )}

              <form
                className="as-form as-verification-form"
                onSubmit={(event) => void submitRequest(event)}
              >
                <div className="as-verification-form__intro">
                  <strong>Thông tin xác minh</strong>
                  <p>Cung cấp thông tin chính xác theo hồ sơ tại trường. Các trường có dấu * là bắt buộc.</p>
                </div>

                <div className="as-two-columns">
                  <label className="as-field">
                    Mã giảng viên <span className="as-required">*</span>
                    <input
                      required
                      minLength={2}
                      maxLength={50}
                      autoComplete="off"
                      placeholder="Ví dụ: GV00123"
                      value={lecturerCode}
                      onChange={(event) => setLecturerCode(event.target.value)}
                    />
                    <small className="as-field-hint">Mã định danh giảng viên do nhà trường cấp.</small>
                  </label>

                  <label className="as-field">
                    Khoa / Bộ môn <span className="as-required">*</span>
                    <input
                      required
                      minLength={2}
                      maxLength={150}
                      placeholder="Ví dụ: Khoa Công nghệ thông tin"
                      value={department}
                      onChange={(event) => setDepartment(event.target.value)}
                    />
                    <small className="as-field-hint">Đơn vị công tác hiện tại của bạn.</small>
                  </label>
                </div>

                <label className="as-field">
                  Email công tác <span className="as-optional">(Không bắt buộc)</span>
                  <input
                    type="email"
                    maxLength={254}
                    autoComplete="email"
                    placeholder="ten@truong.edu.vn"
                    value={workEmail}
                    onChange={(event) => setWorkEmail(event.target.value)}
                  />
                  <small className="as-field-hint">Ưu tiên email do nhà trường cấp để hỗ trợ quá trình đối chiếu.</small>
                </label>

                <label className="as-field">
                  Thông tin bổ sung <span className="as-optional">(Không bắt buộc)</span>
                  <textarea
                    rows={4}
                    maxLength={500}
                    placeholder="Ví dụ: đơn vị công tác, thông tin liên hệ hoặc nội dung giúp ADMIN xác minh hồ sơ..."
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                  />
                  <small className="as-field-hint">{note.length}/500 ký tự</small>
                </label>

                {requestError && (
                  <div className="as-alert as-alert-error" role="alert">
                    {requestError}
                  </div>
                )}

                <div className="as-verification-form__footer">
                  <p>Thông tin được sử dụng để xác minh quyền giảng viên và chỉ hiển thị cho bộ phận quản trị có thẩm quyền.</p>
                  <button
                    type="submit"
                    className="as-button as-button-primary"
                    disabled={!canRequest}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">verified</span>
                    {requestBusy ? "Đang gửi hồ sơ..." : "Gửi yêu cầu xác minh"}
                  </button>
                </div>
              </form>
            </>
          )}

        </section>
      )}

      {/* ============================================== */}
      {/* [06.5] STUDENT - LỊCH SỬ CỦA RIÊNG MÌNH */}
      {/* ============================================== */}

      {isStudent && (
        <section className="as-card">
          <div className="as-section-title as-history-title">
            <h3>Lịch sử xét duyệt của tôi</h3>

            <button
              type="button"
              className="as-button as-button-light"
              onClick={() =>
                setReloadKey(
                  (key) => key + 1
                )
              }
              disabled={requestsLoading}
            >
              Tải lại
            </button>
          </div>

          {requestsLoading ? (
            <p className="as-muted">
              Đang tải hồ sơ...
            </p>
          ) : requests.length === 0 ? (
            <p className="as-muted">
              Chưa có yêu cầu nào.
            </p>
          ) : (
            <div className="as-history-list">
              {requests.map((item) => (
                <article
                  className="as-history-item"
                  key={item.request_id}
                >
                  <div className="as-history-top">
                    <strong>
                      #{item.request_id} · {item.department}
                    </strong>

                    <span
                      className={`as-status as-status-${item.status.toLowerCase()}`}
                    >
                      {statusLabels[item.status]}
                    </span>
                  </div>

                  <p>
                    Mã GV: {item.lecturer_code}
                    {" · "}
                    Gửi: {formatDate(item.created_at)}
                  </p>

                  {item.review_note && (
                    <p>
                      <b>Ghi chú ADMIN:</b>{" "}
                      {item.review_note}
                    </p>
                  )}

                  {item.status === "APPROVED" && (
                    <div className="as-alert as-alert-info">
                      Hồ sơ được duyệt. Đăng nhập lại
                      để nhận quyền TEACHER.

                      <button
                        type="button"
                        className="as-button as-button-light"
                        onClick={onLogout}
                      >
                        Đăng xuất
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
