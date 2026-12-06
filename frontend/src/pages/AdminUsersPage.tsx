import { confirmAction } from "../components/confirmAction";

import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";

import { apiRequest } from "../services/api";
import "./DocumentsPage.css";

type Role = "ADMIN" | "TEACHER" | "STUDENT";
type EditableRole = "TEACHER" | "STUDENT";
type FilterRole = "ALL" | Role;
type FilterStatus = "ALL" | "ACTIVE" | "INACTIVE";

interface UserItem {
  user_id: number;
  full_name: string;
  email: string;
  role: Role;
  is_active: number;
}

interface ApiResponse<T = undefined> {
  success: boolean;
  message?: string;
  data?: T;
}

interface Props {
  token: string;
}

const ROLE_LABEL: Record<Role, string> = {
  STUDENT: "Sinh viên",
  TEACHER: "Giảng viên",
  ADMIN: "Quản trị viên",
};

const inputStyle = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: 9,
  border: "1px solid #ddd8e9",
  boxSizing: "border-box",
  font: "inherit",
  fontSize: 13,
} as const;

const actionStyle = {
  borderRadius: 8,
  border: "1px solid #dcd4eb",
  background: "#faf8fe",
  color: "#6845a7",
  padding: "8px 11px",
  fontSize: 12,
  fontWeight: 650,
  cursor: "pointer",
} as const;

export default function AdminUsersPage({ token }: Props) {
  const [users, setUsers] = useState<UserItem[]>([]);
  const [query, setQuery] = useState("");

  const [roleFilter, setRoleFilter] =
    useState<FilterRole>("ALL");

  const [statusFilter, setStatusFilter] =
    useState<FilterStatus>("ALL");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [editing, setEditing] =
    useState<UserItem | "CREATE" | null>(null);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [role, setRole] =
    useState<EditableRole>("STUDENT");

  const [showPassword, setShowPassword] =
    useState(false);

  // ====================================================
  // [01] LOAD USERS
  // ====================================================

  useEffect(() => {
    const controller = new AbortController();

    async function loadUsers() {
      setLoading(true);
      setError("");

      try {
        const result = await apiRequest<
          ApiResponse<UserItem[]>
        >("/admin/users", {
          method: "GET",
          token,
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;

        if (
          !result.success ||
          !Array.isArray(result.data)
        ) {
          throw new Error(
            result.message ||
              "Danh sách tài khoản không hợp lệ."
          );
        }

        setUsers(result.data);
      } catch (err) {
        if (!controller.signal.aborted) {
          setUsers([]);

          setError(
            err instanceof Error
              ? err.message
              : "Không thể tải tài khoản."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadUsers();

    return () => controller.abort();
  }, [token, reloadKey]);

  // ====================================================
  // [02] FILTER USERS
  // ====================================================

  const filtered = useMemo(() => {
    const key = query
      .trim()
      .toLocaleLowerCase("vi");

    return users.filter((user) => {
      if (
        roleFilter !== "ALL" &&
        user.role !== roleFilter
      ) {
        return false;
      }

      if (
        statusFilter === "ACTIVE" &&
        Number(user.is_active) !== 1
      ) {
        return false;
      }

      if (
        statusFilter === "INACTIVE" &&
        Number(user.is_active) === 1
      ) {
        return false;
      }

      return (
        !key ||
        [
          user.full_name,
          user.email,
          String(user.user_id),
        ]
          .join(" ")
          .toLocaleLowerCase("vi")
          .includes(key)
      );
    });
  }, [users, query, roleFilter, statusFilter]);

  const refresh = () =>
    setReloadKey((value) => value + 1);

  // ====================================================
  // [03] OPEN CREATE / EDIT
  // ====================================================

  const openCreate = () => {
    setEditing("CREATE");
    setFullName("");
    setEmail("");
    setPassword("");
    setRole("STUDENT");
    setShowPassword(false);
    setError("");
    setNotice("");
  };

  const openEdit = (user: UserItem) => {
    if (user.role === "ADMIN") return;

    setEditing(user);
    setFullName(user.full_name);
    setEmail(user.email);
    setPassword("");
    setRole(user.role);
    setShowPassword(false);
    setError("");
    setNotice("");
  };

  // ====================================================
  // [04] SAVE CREATE / UPDATE
  // ====================================================

  const handleSave = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (!editing || busy) return;

    const creating = editing === "CREATE";

    if (
      fullName.trim().length < 1 ||
      fullName.trim().length > 100
    ) {
      setError(
        "Họ tên phải từ 1 đến 100 ký tự."
      );
      return;
    }

    if (creating && password.length < 8) {
      setError(
        "Mật khẩu phải có ít nhất 8 ký tự."
      );
      return;
    }

    if (
      !creating &&
      editing.role === "TEACHER" &&
      role === "STUDENT"
    ) {
      const ok = (await confirmAction("Hạ tài khoản xuống SINH VIÊN sẽ xóa " +
          "phân công các môn đang phụ trách. " +
          "Bạn có muốn tiếp tục?", { title: "Thay đổi vai trò", confirmLabel: "Hạ vai trò", tone: "danger" }));

      if (!ok) return;
    }

    setBusy(true);
    setError("");

    try {
      const endpoint = creating
        ? "/admin/users"
        : `/admin/users/${editing.user_id}`;

      const result = await apiRequest<ApiResponse>(
        endpoint,
        {
          method: creating ? "POST" : "PATCH",
          token,
          body: JSON.stringify({
            full_name: fullName.trim(),
            email: email.trim(),
            role,
            ...(creating ? { password } : {}),
          }),
        }
      );

      if (!result.success) {
        throw new Error(
          result.message ||
            "Không lưu được tài khoản."
        );
      }

      setNotice(
        result.message ||
          "Đã cập nhật tài khoản."
      );

      setEditing(null);
      setPassword("");
      refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Lỗi cập nhật tài khoản."
      );
    } finally {
      setBusy(false);
    }
  };

  // ====================================================
  // [05] DISABLE / RESTORE
  // ====================================================

  const changeStatus = async (user: UserItem) => {
    if (busy || user.role === "ADMIN") return;

    const active = Number(user.is_active) === 1;

    const action = active
      ? "vô hiệu hóa"
      : "kích hoạt lại";

    if (
      !(await confirmAction(`Bạn chắc chắn muốn ${action} ` +
          `tài khoản ${user.email}?`, { title: active ? "Vô hiệu hóa tài khoản" : "Kích hoạt tài khoản", confirmLabel: active ? "Vô hiệu hóa" : "Kích hoạt lại", tone: active ? "danger" : "primary" }))
    ) {
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");

    try {
      const result = await apiRequest<ApiResponse>(
        `/admin/users/${user.user_id}${
          active ? "" : "/restore"
        }`,
        {
          method: active ? "DELETE" : "PATCH",
          token,
        }
      );

      if (!result.success) {
        throw new Error(
          result.message ||
            "Cập nhật trạng thái thất bại."
        );
      }

      setNotice(
        result.message ||
          "Đã đổi trạng thái tài khoản."
      );

      refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không đổi được trạng thái."
      );
    } finally {
      setBusy(false);
    }
  };

  // ====================================================
  // [06] STATISTICS
  // ====================================================

  const total = users.length;

  const totalRole = (value: Role) =>
    users.filter(
      (item) => item.role === value
    ).length;

  const inactiveCount = users.filter(
    (item) => Number(item.is_active) !== 1
  ).length;

  // ====================================================
  // [07] RENDER
  // ====================================================

  return (
    <section className="kd-documents">
      {/* HEADER */}

      <div className="kd-documents__header">
        <div>
          <div className="kd-documents__eyebrow">
            KDOCUMENT LMS · DAY24
          </div>

          <h2>Quản lý người dùng</h2>

          <p>
            Tạo tài khoản, cập nhật vai trò và
            vô hiệu hóa tài khoản khi cần.
          </p>
        </div>

        <div
          style={{
            display: "flex",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <button
            type="button"
            className="kd-documents__secondary"
            onClick={refresh}
            disabled={loading || busy}
          >
            Làm mới
          </button>

          <button
            type="button"
            className="kd-documents__primary"
            onClick={openCreate}
            disabled={busy}
          >
            + Tạo tài khoản
          </button>
        </div>
      </div>

      {/* THÔNG BÁO */}

      {notice && (
        <p
          role="status"
          style={{
            background: "#eefbf3",
            color: "#196840",
            padding: 12,
            borderRadius: 9,
          }}
        >
          {notice}
        </p>
      )}

      {!editing && error && (
        <p
          className="kd-documents__error"
          role="alert"
        >
          {error}
        </p>
      )}

      {/* THỐNG KÊ */}

      <div
        style={{
          display: "grid",
          gridTemplateColumns:
            "repeat(auto-fit,minmax(145px,1fr))",
          gap: 12,
          marginBottom: 20,
        }}
      >
        {[
          ["Tổng tài khoản", total],
          ["Sinh viên", totalRole("STUDENT")],
          ["Giảng viên", totalRole("TEACHER")],
          ["Quản trị viên", totalRole("ADMIN")],
          ["Đã vô hiệu hóa", inactiveCount],
        ].map(([label, count]) => (
          <div
            className="kd-documents__panel"
            key={label}
            style={{
              margin: 0,
              padding: 16,
            }}
          >
            <span
              style={{
                fontSize: 12,
                color: "#766d85",
              }}
            >
              {label}
            </span>

            <strong
              style={{
                display: "block",
                marginTop: 8,
                fontSize: 24,
                color: "#6845a7",
              }}
            >
              {count}
            </strong>
          </div>
        ))}
      </div>

      {/* DANH SÁCH */}

      <div className="kd-documents__panel">
        <h3>
          <span className="material-symbols-outlined">
            manage_accounts
          </span>
          Danh sách tài khoản
        </h3>

        {/* BỘ LỌC */}

        <div
          style={{
            display: "grid",
            gridTemplateColumns:
              "repeat(auto-fit,minmax(190px,1fr))",
            gap: 12,
            margin: "15px 0",
          }}
        >
          <label className="kd-documents__field">
            <span>Tìm kiếm</span>

            <input
              type="search"
              placeholder="Tên, email, ID..."
              value={query}
              onChange={(event) =>
                setQuery(event.target.value)
              }
            />
          </label>

          <label className="kd-documents__field">
            <span>Vai trò</span>

            <select
              value={roleFilter}
              onChange={(event) =>
                setRoleFilter(
                  event.target.value as FilterRole
                )
              }
            >
              <option value="ALL">
                Tất cả vai trò
              </option>

              <option value="STUDENT">
                Sinh viên
              </option>

              <option value="TEACHER">
                Giảng viên
              </option>

              <option value="ADMIN">
                Quản trị viên
              </option>
            </select>
          </label>

          <label className="kd-documents__field">
            <span>Trạng thái</span>

            <select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(
                  event.target.value as FilterStatus
                )
              }
            >
              <option value="ALL">
                Tất cả trạng thái
              </option>

              <option value="ACTIVE">
                Đang hoạt động
              </option>

              <option value="INACTIVE">
                Đã vô hiệu hóa
              </option>
            </select>
          </label>
        </div>

        <p className="kd-documents__hint">
          Hiển thị {filtered.length} / {total} tài
          khoản (API tối đa 500).
        </p>

        {loading ? (
          <p className="kd-documents__hint">
            Đang tải tài khoản...
          </p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: 12,
              }}
            >
              <thead>
                <tr>
                  {[
                    "ID",
                    "Họ và tên",
                    "Email",
                    "Vai trò",
                    "Trạng thái",
                    "Thao tác",
                  ].map((heading) => (
                    <th
                      key={heading}
                      style={{
                        padding: 12,
                        borderBottom:
                          "1px solid #e9e6f1",
                        textAlign: "left",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {filtered.map((user) => {
                  const active =
                    Number(user.is_active) === 1;

                  return (
                    <tr
                      key={user.user_id}
                      style={{
                        borderBottom:
                          "1px solid #f0edf5",
                      }}
                    >
                      <td style={{ padding: 12 }}>
                        #{user.user_id}
                      </td>

                      <td
                        style={{
                          padding: 12,
                          fontWeight: 650,
                        }}
                      >
                        {user.full_name}
                      </td>

                      <td style={{ padding: 12 }}>
                        {user.email}
                      </td>

                      <td style={{ padding: 12 }}>
                        {ROLE_LABEL[user.role] ||
                          user.role}
                      </td>

                      <td
                        style={{
                          padding: 12,
                          color: active
                            ? "#238450"
                            : "#aa334b",
                          fontWeight: 650,
                        }}
                      >
                        {active
                          ? "Hoạt động"
                          : "Vô hiệu hóa"}
                      </td>

                      <td
                        style={{
                          padding: 12,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {user.role === "ADMIN" ? (
                          <span
                            style={{
                              color: "#847e92",
                            }}
                          >
                            Được bảo vệ
                          </span>
                        ) : (
                          <div
                            style={{
                              display: "flex",
                              gap: 6,
                              flexWrap: "wrap",
                            }}
                          >
                            <button
                              type="button"
                              style={actionStyle}
                              disabled={busy}
                              onClick={() =>
                                openEdit(user)
                              }
                            >
                              Sửa
                            </button>

                            <button
                              type="button"
                              style={{
                                ...actionStyle,
                                color: active
                                  ? "#b03850"
                                  : "#277247",
                              }}
                              disabled={busy}
                              onClick={() =>
                                void changeStatus(user)
                              }
                            >
                              {active
                                ? "Vô hiệu hóa"
                                : "Kích hoạt"}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {filtered.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      style={{
                        textAlign: "center",
                        padding: 24,
                        color: "#7a7487",
                      }}
                    >
                      Không có tài khoản phù hợp.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL CREATE / EDIT */}

      {editing && (
        <div
          role="presentation"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 11000,
            background: "#1d1637a8",
            display: "grid",
            placeItems: "center",
            padding: 15,
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={
              editing === "CREATE"
                ? "Tạo tài khoản"
                : "Sửa tài khoản"
            }
            style={{
              width: "100%",
              maxWidth: 490,
              borderRadius: 14,
              background: "#fff",
              padding: 24,
              boxSizing: "border-box",
              boxShadow: "0 14px 44px #0003",
            }}
          >
            <h3 style={{ margin: "0 0 6px" }}>
              {editing === "CREATE"
                ? "Tạo tài khoản mới"
                : `Chỉnh sửa #${editing.user_id}`}
            </h3>

            <p
              style={{
                fontSize: 12,
                color: "#786f89",
                marginBottom: 18,
              }}
            >
              {editing === "CREATE"
                ? "ADMIN có thể tạo sinh viên hoặc giảng viên."
                : "Đổi vai trò sẽ yêu cầu tài khoản đăng nhập lại."}
            </p>

            {error && (
              <p
                role="alert"
                style={{
                  background: "#fff0f2",
                  color: "#a32946",
                  padding: 10,
                  borderRadius: 8,
                  fontSize: 12,
                }}
              >
                {error}
              </p>
            )}

            <form
              onSubmit={(event) =>
                void handleSave(event)
              }
              style={{
                display: "grid",
                gap: 14,
              }}
            >
              <label
                style={{
                  display: "grid",
                  gap: 5,
                  fontSize: 12,
                  fontWeight: 650,
                }}
              >
                Họ và tên

                <input
                  style={inputStyle}
                  value={fullName}
                  maxLength={100}
                  required
                  onChange={(event) =>
                    setFullName(event.target.value)
                  }
                />
              </label>

              <label
                style={{
                  display: "grid",
                  gap: 5,
                  fontSize: 12,
                  fontWeight: 650,
                }}
              >
                Email

                <input
                  style={inputStyle}
                  type="email"
                  value={email}
                  maxLength={254}
                  required
                  onChange={(event) =>
                    setEmail(event.target.value)
                  }
                />
              </label>

              {editing === "CREATE" && (
                <label
                  style={{
                    display: "grid",
                    gap: 5,
                    fontSize: 12,
                    fontWeight: 650,
                  }}
                >
                  Mật khẩu ban đầu (ít nhất 8 ký tự)

                  <div
                    style={{
                      display: "flex",
                      gap: 6,
                    }}
                  >
                    <input
                      style={inputStyle}
                      type={
                        showPassword
                          ? "text"
                          : "password"
                      }
                      value={password}
                      required
                      autoComplete="new-password"
                      onChange={(event) =>
                        setPassword(
                          event.target.value
                        )
                      }
                    />

                    <button
                      type="button"
                      onClick={() =>
                        setShowPassword(
                          (value) => !value
                        )
                      }
                      style={actionStyle}
                    >
                      {showPassword ? "Ẩn" : "Hiện"}
                    </button>
                  </div>
                </label>
              )}

              <label
                style={{
                  display: "grid",
                  gap: 5,
                  fontSize: 12,
                  fontWeight: 650,
                }}
              >
                Vai trò

                <select
                  style={inputStyle}
                  value={role}
                  onChange={(event) =>
                    setRole(
                      event.target
                        .value as EditableRole
                    )
                  }
                >
                  <option value="STUDENT">
                    Sinh viên
                  </option>

                  <option value="TEACHER">
                    Giảng viên
                  </option>
                </select>
              </label>

              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: 8,
                  marginTop: 8,
                }}
              >
                <button
                  type="button"
                  style={actionStyle}
                  disabled={busy}
                  onClick={() => {
                    setEditing(null);
                    setError("");
                  }}
                >
                  Hủy
                </button>

                <button
                  type="submit"
                  className="kd-documents__primary"
                  disabled={busy}
                >
                  {busy
                    ? "Đang lưu..."
                    : "Lưu tài khoản"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
