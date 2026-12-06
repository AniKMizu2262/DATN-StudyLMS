import { confirmAction } from "../components/confirmAction";

import { useEffect, useMemo, useState } from "react";
import { apiRequest } from "../services/api";
import "./AdminTeacherRequestsPage.css";

// ======================================================
// KDOCUMENT | DAY25 - ADMIN XÉT DUYỆT GIẢNG VIÊN
//
// [01] Chờ xét duyệt.
// [02] Lịch sử APPROVED / REJECTED.
// [03] Tìm kiếm và lọc lịch sử.
// [04] Phê duyệt / từ chối có xác nhận.
// [05] Tự chuyển sang lịch sử sau khi xử lý.
//
// Dữ liệu lấy từ MySQL thông qua backend.
// Backend mới là nơi kiểm tra quyền ADMIN.
// ======================================================

type RequestStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED";

type ViewTab = "pending" | "history";

type HistoryFilter =
  | "ALL"
  | "APPROVED"
  | "REJECTED";

interface TeacherRequest {
  request_id: number;
  user_id: number;
  full_name: string;
  email: string;
  current_role: string;

  lecturer_code: string;
  department: string;
  work_email: string | null;
  note: string | null;

  status: RequestStatus;
  review_note: string | null;
  reviewer_id: number | null;

  created_at: string;
  reviewed_at: string | null;
}

interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data?: T;
}

interface Props {
  token: string;
}

const STATUS_LABELS: Record<RequestStatus, string> = {
  PENDING: "Chờ xét duyệt",
  APPROVED: "Đã phê duyệt",
  REJECTED: "Đã từ chối",
};

// ======================================================
// [01] HÀM HỖ TRỢ
// ======================================================

// Định dạng thời gian theo giờ Việt Nam.
function formatDate(raw: string | null): string {
  if (!raw) return "—";

  const parsed = new Date(raw);

  if (Number.isNaN(parsed.getTime())) {
    return raw;
  }

  return parsed.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour12: false,
  });
}

// Chuẩn hóa từ khóa để tìm kiếm không phân biệt dấu.
function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .trim();
}

// ======================================================
// [02] COMPONENT CHÍNH
// ======================================================

export default function AdminTeacherRequestsPage({
  token,
}: Props) {
  // Tab đang mở.
  const [tab, setTab] = useState<ViewTab>("pending");

  // Bộ lọc riêng cho lịch sử.
  const [historyFilter, setHistoryFilter] =
    useState<HistoryFilter>("ALL");

  const [keyword, setKeyword] = useState("");

  // Danh sách hồ sơ từ backend.
  const [items, setItems] =
    useState<TeacherRequest[]>([]);

  // Ghi chú tương ứng từng hồ sơ.
  const [notes, setNotes] =
    useState<Record<number, string>>({});

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] =
    useState<number | null>(null);

  const [reloadKey, setReloadKey] = useState(0);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // ====================================================
  // [03] TẢI DANH SÁCH TỪ BACKEND
  //
  // Gọi riêng ba trạng thái:
  // - PENDING
  // - APPROVED
  // - REJECTED
  //
  // Tránh trường hợp một trạng thái chiếm toàn bộ
  // giới hạn 100 hồ sơ của API ?status=ALL.
  // ====================================================

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      setLoading(true);
      setError("");

      try {
        const statuses: RequestStatus[] = [
          "PENDING",
          "APPROVED",
          "REJECTED",
        ];

        const groups = await Promise.all(
          statuses.map(async (status) => {
            const response =
              await apiRequest<
                ApiResponse<TeacherRequest[]>
              >(
                `/teacher-verifications/admin?status=${status}`,
                {
                  method: "GET",
                  token,
                  signal: controller.signal,
                }
              );

            if (
              !response.success ||
              !Array.isArray(response.data)
            ) {
              throw new Error(
                response.message ||
                  "Không thể tải lịch sử xét duyệt."
              );
            }

            return response.data;
          })
        );

        if (!controller.signal.aborted) {
          setItems(groups.flat());
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Không thể tải hồ sơ."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => controller.abort();
  }, [token, reloadKey]);

  // ====================================================
  // [04] TÁCH HỒ SƠ CHỜ DUYỆT VÀ LỊCH SỬ
  // ====================================================

  const pendingItems = useMemo(
    () =>
      items.filter(
        (item) => item.status === "PENDING"
      ),
    [items]
  );

  const historyItems = useMemo(
    () =>
      items
        .filter((item) => item.status !== "PENDING")
        .sort((a, b) => {
          const left = a.reviewed_at
            ? new Date(a.reviewed_at).getTime()
            : 0;

          const right = b.reviewed_at
            ? new Date(b.reviewed_at).getTime()
            : 0;

          return (
            right - left ||
            b.request_id - a.request_id
          );
        }),
    [items]
  );

  const approvedCount = historyItems.filter(
    (item) => item.status === "APPROVED"
  ).length;

  const rejectedCount = historyItems.filter(
    (item) => item.status === "REJECTED"
  ).length;

  // ====================================================
  // [05] LỌC DANH SÁCH THEO TAB VÀ TỪ KHÓA
  // ====================================================

  const visibleItems = useMemo(() => {
    const base =
      tab === "pending"
        ? pendingItems
        : historyItems;

    const search = normalizeText(keyword);

    return base.filter((item) => {
      if (
        tab === "history" &&
        historyFilter !== "ALL" &&
        item.status !== historyFilter
      ) {
        return false;
      }

      if (!search) return true;

      const haystack = normalizeText(
        [
          item.full_name,
          item.email,
          item.lecturer_code,
          item.department,
          item.work_email ?? "",
          String(item.request_id),
        ].join(" ")
      );

      return haystack.includes(search);
    });
  }, [
    tab,
    historyFilter,
    keyword,
    pendingItems,
    historyItems,
  ]);

  // ====================================================
  // [06] PHÊ DUYỆT / TỪ CHỐI
  //
  // Backend thực hiện:
  // - Kiểm tra ADMIN.
  // - Cập nhật teacher_verification_requests.
  // - Nếu duyệt: cấp TEACHER, tăng auth_version.
  //
  // Sau khi thành công, chuyển sang tab lịch sử
  // và tải lại dữ liệu MySQL.
  // ====================================================

  const handleReview = async (
    item: TeacherRequest,
    decision: "APPROVED" | "REJECTED"
  ) => {
    if (busyId !== null) return;

    const reviewNote = (
      notes[item.request_id] || ""
    ).trim();

    if (
      decision === "REJECTED" &&
      reviewNote.length < 5
    ) {
      setError(
        "Từ chối yêu cầu cần ghi lý do từ 5 ký tự trở lên."
      );
      return;
    }

    const confirmed = (await confirmAction(decision === "APPROVED"
        ? `Đã đối chiếu thông tin của ${item.full_name} ` +
          `(${item.email}) với hồ sơ nhà trường ` +
          "và xác nhận cấp TEACHER?"
        : `Xác nhận từ chối hồ sơ #${item.request_id} ` +
          `của ${item.full_name}?`, { title: decision === "APPROVED" ? "Duyệt hồ sơ giảng viên" : "Từ chối hồ sơ", confirmLabel: decision === "APPROVED" ? "Duyệt hồ sơ" : "Từ chối", tone: decision === "APPROVED" ? "primary" : "danger" }));

    if (!confirmed) return;

    setBusyId(item.request_id);
    setError("");
    setNotice("");

    try {
      const response =
        await apiRequest<ApiResponse<undefined>>(
          `/teacher-verifications/admin/${item.request_id}`,
          {
            method: "PATCH",
            token,
            body: JSON.stringify({
              decision,
              review_note: reviewNote,
            }),
          }
        );

      if (!response.success) {
        throw new Error(
          response.message ||
            "Không thể xét duyệt hồ sơ."
        );
      }

      // Thông báo thao tác thành công.
      setNotice(
        response.message ||
          "Đã lưu quyết định xét duyệt."
      );

      // Mở lịch sử và lọc theo kết quả vừa xử lý.
      setTab("history");
      setHistoryFilter(decision);
      setKeyword("");

      // Đọc lại dữ liệu từ database.
      setReloadKey((value) => value + 1);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Xét duyệt thất bại."
      );
    } finally {
      setBusyId(null);
    }
  };

  // ====================================================
  // [07] GIAO DIỆN
  // ====================================================

  return (
    <div className="tv-page">
      {/* ============================================== */}
      {/* [07.1] TIÊU ĐỀ */}
      {/* ============================================== */}

      <header className="tv-header">
        <div>
          <div className="tv-eyebrow">
            <span
              className="material-symbols-outlined"
              aria-hidden="true"
            >
              verified_user
            </span>

            QUẢN TRỊ HỆ THỐNG
          </div>

          <h2>Xét duyệt giảng viên</h2>

          <p>
            Đối chiếu hồ sơ, phê duyệt và theo dõi
            lịch sử cấp quyền TEACHER.
          </p>
        </div>

        <button
          type="button"
          className="tv-button tv-button-secondary"
          onClick={() =>
            setReloadKey((value) => value + 1)
          }
          disabled={loading || busyId !== null}
        >
          <span
            className="material-symbols-outlined"
            aria-hidden="true"
          >
            refresh
          </span>

          Tải lại
        </button>
      </header>

      {/* ============================================== */}
      {/* [07.2] THỐNG KÊ TỔNG QUAN */}
      {/* ============================================== */}

      <div className="tv-stats">
        <div className="tv-stat">
          <span>Chờ xét duyệt</span>
          <strong>{pendingItems.length}</strong>
          <small>Cần ADMIN xử lý</small>
        </div>

        <div className="tv-stat">
          <span>Đã phê duyệt</span>
          <strong>{approvedCount}</strong>
          <small>Đã cấp quyền TEACHER</small>
        </div>

        <div className="tv-stat">
          <span>Đã từ chối</span>
          <strong>{rejectedCount}</strong>
          <small>Có lưu lý do xét duyệt</small>
        </div>
      </div>

      {/* ============================================== */}
      {/* [07.3] THÔNG BÁO */}
      {/* ============================================== */}

      {notice && (
        <div
          className="tv-alert tv-alert-success"
          role="status"
        >
          {notice}
        </div>
      )}

      {error && (
        <div
          className="tv-alert tv-alert-error"
          role="alert"
        >
          {error}
        </div>
      )}

      {/* ============================================== */}
      {/* [07.4] TABS / BỘ LỌC / TÌM KIẾM */}
      {/* ============================================== */}

      <div className="tv-toolbar">
        <div
          className="tv-tabs"
          role="tablist"
          aria-label="Nhóm hồ sơ giảng viên"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "pending"}
            className={`tv-tab ${
              tab === "pending" ? "tv-tab-active" : ""
            }`}
            onClick={() => {
              setTab("pending");
              setKeyword("");
            }}
          >
            Chờ xét duyệt
            <span>{pendingItems.length}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === "history"}
            className={`tv-tab ${
              tab === "history" ? "tv-tab-active" : ""
            }`}
            onClick={() => {
              setTab("history");
              setKeyword("");
            }}
          >
            Lịch sử xử lý
            <span>{historyItems.length}</span>
          </button>
        </div>

        <div className="tv-filters">
          {tab === "history" && (
            <select
              aria-label="Lọc lịch sử theo kết quả"
              value={historyFilter}
              onChange={(event) =>
                setHistoryFilter(
                  event.target.value as HistoryFilter
                )
              }
            >
              <option value="ALL">
                Tất cả kết quả
              </option>
              <option value="APPROVED">
                Đã phê duyệt
              </option>
              <option value="REJECTED">
                Đã từ chối
              </option>
            </select>
          )}

          <div className="tv-search">
            <span
              className="material-symbols-outlined"
              aria-hidden="true"
            >
              search
            </span>

            <input
              type="search"
              aria-label="Tìm kiếm hồ sơ"
              placeholder="Tên, email, mã GV..."
              value={keyword}
              onChange={(event) =>
                setKeyword(event.target.value)
              }
            />
          </div>
        </div>
      </div>

      {/* ============================================== */}
      {/* [07.5] DANH SÁCH HỒ SƠ */}
      {/* ============================================== */}

      <section
        className="tv-list"
        aria-label={
          tab === "pending"
            ? "Hồ sơ chờ xử lý"
            : "Lịch sử xét duyệt"
        }
      >
        {loading ? (
          <div className="tv-empty">
            Đang tải dữ liệu...
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="tv-empty">
            <span
              className="material-symbols-outlined"
              aria-hidden="true"
            >
              inbox
            </span>

            <strong>
              {tab === "pending"
                ? "Không có hồ sơ cần duyệt"
                : "Chưa có lịch sử phù hợp"}
            </strong>

            <p>
              {keyword
                ? "Thử tìm với từ khóa khác."
                : "Dữ liệu sẽ xuất hiện tại đây khi có yêu cầu tương ứng."}
            </p>
          </div>
        ) : (
          visibleItems.map((item) => (
            <article
              className="tv-request"
              key={item.request_id}
            >
              {/* THÔNG TIN NGƯỜI YÊU CẦU */}

              <div className="tv-request-header">
                <div className="tv-person">
                  <div
                    className="tv-avatar"
                    aria-hidden="true"
                  >
                    {item.full_name
                      ?.trim()
                      .charAt(0)
                      .toUpperCase() || "U"}
                  </div>

                  <div>
                    <h3>{item.full_name}</h3>

                    <p>
                      {item.email}
                      {" · "}
                      Hồ sơ #{item.request_id}
                    </p>
                  </div>
                </div>

                <span
                  className={`tv-status tv-status-${item.status.toLowerCase()}`}
                >
                  {STATUS_LABELS[item.status]}
                </span>
              </div>

              {/* THÔNG TIN HỒ SƠ GIẢNG VIÊN */}

              <div className="tv-details">
                <div>
                  <span>Mã giảng viên</span>
                  <strong>{item.lecturer_code}</strong>
                </div>

                <div>
                  <span>Khoa / bộ môn</span>
                  <strong>{item.department}</strong>
                </div>

                <div>
                  <span>Email công tác khai báo</span>
                  <strong>
                    {item.work_email ||
                      "Chưa cung cấp"}
                  </strong>
                </div>

                <div>
                  <span>Ngày gửi yêu cầu</span>
                  <strong>
                    {formatDate(item.created_at)}
                  </strong>
                </div>
              </div>

              {item.note && (
                <div className="tv-person-note">
                  <strong>Ghi chú người gửi:</strong>{" "}
                  {item.note}
                </div>
              )}

              {/* HỒ SƠ ĐANG CHỜ: HIỂN THỊ NÚT DUYỆT */}

              {item.status === "PENDING" ? (
                <div className="tv-review-panel">
                  <label
                    htmlFor={`tv-note-${item.request_id}`}
                  >
                    Kết quả đối chiếu / lý do từ chối
                  </label>

                  <textarea
                    id={`tv-note-${item.request_id}`}
                    rows={3}
                    maxLength={500}
                    placeholder="Ví dụ: Đã đối chiếu mã GV với danh sách của khoa..."
                    value={
                      notes[item.request_id] || ""
                    }
                    onChange={(event) =>
                      setNotes((old) => ({
                        ...old,
                        [item.request_id]:
                          event.target.value,
                      }))
                    }
                    disabled={busyId !== null}
                  />

                  <div className="tv-actions">
                    <button
                      type="button"
                      className="tv-button tv-button-primary"
                      disabled={busyId !== null}
                      onClick={() =>
                        void handleReview(
                          item,
                          "APPROVED"
                        )
                      }
                    >
                      <span
                        className="material-symbols-outlined"
                        aria-hidden="true"
                      >
                        check_circle
                      </span>

                      {busyId === item.request_id
                        ? "Đang xử lý..."
                        : "Phê duyệt"}
                    </button>

                    <button
                      type="button"
                      className="tv-button tv-button-danger"
                      disabled={busyId !== null}
                      onClick={() =>
                        void handleReview(
                          item,
                          "REJECTED"
                        )
                      }
                    >
                      <span
                        className="material-symbols-outlined"
                        aria-hidden="true"
                      >
                        cancel
                      </span>

                      Từ chối
                    </button>
                  </div>
                </div>
              ) : (
                // HỒ SƠ ĐÃ XỬ LÝ: HIỂN THỊ LỊCH SỬ
                <div className="tv-history-panel">
                  <div>
                    <span
                      className="material-symbols-outlined"
                      aria-hidden="true"
                    >
                      history
                    </span>

                    <strong>Đã xử lý:</strong>
                    {" "}
                    {formatDate(item.reviewed_at)}

                    <span className="tv-dot">·</span>
                    ADMIN #{item.reviewer_id ?? "—"}
                  </div>

                  <p>
                    <strong>Ghi chú xét duyệt:</strong>
                    {" "}
                    {item.review_note ||
                      "Không có ghi chú."}
                  </p>
                </div>
              )}
            </article>
          ))
        )}
      </section>

      <p className="tv-footnote">
        Lịch sử lấy từ bảng{" "}
        <code>
          teacher_verification_requests
        </code>
        . Mỗi trạng thái hiện tải tối đa 100 hồ sơ
        gần nhất theo giới hạn API hiện tại.
      </p>
    </div>
  );
}
