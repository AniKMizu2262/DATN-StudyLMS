
import { useEffect, useMemo, useState } from "react";
import { apiRequest } from "../services/api";
import DocumentMetadataEditor from "../components/DocumentMetadataEditor";
import "./DocumentsPage.css";

type ApiResponse<T = unknown> = {
  success: boolean;
  message?: string;
  data?: T;
};

type Subject = {
  subject_id: number;
  subject_code: string;
  subject_name: string;
};

type Material = {
  document_id: number;
  subject_id: number | null;
  title: string;
  visibility: string;
  status: string;
  review_status: string;
  rejection_reason?: string | null;
  created_at?: string | null;
  deleted_at?: string | null;
};

type Props = {
  token: string;
  role: string;
};

type Filter = "ALL" | "READY" | "PENDING" | "REJECTED";
type View = "active" | "trash";

// ======================================================
// HELPERS
// ======================================================

function getList<T>(value: unknown): T[] {
  if (Array.isArray(value)) {
    return value as T[];
  }

  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;

    for (const key of [
      "subjects",
      "documents",
      "items",
      "rows",
      "results",
    ]) {
      if (Array.isArray(object[key])) {
        return object[key] as T[];
      }
    }
  }

  throw new Error("API trả về danh sách không hợp lệ.");
}

function reviewLabel(doc: Material): string {
  if (doc.review_status === "REJECTED") {
    return "Đã từ chối";
  }

  if (doc.review_status === "PENDING") {
    return "Chờ duyệt";
  }

  if (
    doc.review_status === "APPROVED" &&
    doc.status === "READY"
  ) {
    return "Đã duyệt · RAG sẵn sàng";
  }

  if (doc.review_status === "APPROVED") {
    return "Đã duyệt · Chờ RAG";
  }

  return `${doc.review_status} · ${doc.status}`;
}

function dateText(value?: string | null): string {
  if (!value) return "—";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("vi-VN");
}

// ======================================================
// DAY22 - QUẢN LÝ HỌC LIỆU THEO MÔN
// ======================================================

export default function CourseMaterialsPage({
  token,
  role,
}: Props) {
  const teacher = role === "TEACHER";

  const [subjects, setSubjects] =
    useState<Subject[]>([]);

  const [documents, setDocuments] =
    useState<Material[]>([]);

  const [trashed, setTrashed] =
    useState<Material[]>([]);

  const [subjectId, setSubjectId] =
    useState("");

  const [view, setView] =
    useState<View>("active");

  const [query, setQuery] =
    useState("");

  const [filter, setFilter] =
    useState<Filter>("ALL");

  const [loading, setLoading] =
    useState(true);

  const [reloadKey, setReloadKey] =
    useState(0);

  const [openingId, setOpeningId] =
    useState<number | null>(null);

  const [busyId, setBusyId] =
    useState<number | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] =
    useState<number | null>(null);

  const [error, setError] =
    useState("");

  const [notice, setNotice] =
    useState("");

  const refresh = () => {
    setReloadKey((value) => value + 1);
  };

  // ====================================================
  // [01] LOAD MÔN HỌC, TÀI LIỆU VÀ THÙNG RÁC
  // ====================================================

  useEffect(() => {
    if (!teacher) {
      setLoading(false);
      return;
    }

    const controller = new AbortController();

    const load = async () => {
      setLoading(true);
      setError("");

      try {
        const [
          subjectResponse,
          managedResponse,
          trashResponse,
        ] = await Promise.all([
          apiRequest<ApiResponse>(
            "/subjects/mine",
            {
              token,
              method: "GET",
              signal: controller.signal,
            }
          ),

          apiRequest<ApiResponse>(
            "/documents/managed",
            {
              token,
              method: "GET",
              signal: controller.signal,
            }
          ),

          apiRequest<ApiResponse>(
            "/documents/trash",
            {
              token,
              method: "GET",
              signal: controller.signal,
            }
          ),
        ]);

        if (controller.signal.aborted) return;

        if (
          !subjectResponse.success ||
          !managedResponse.success ||
          !trashResponse.success
        ) {
          throw new Error(
            subjectResponse.message ||
              managedResponse.message ||
              trashResponse.message ||
              "Không tải được học liệu."
          );
        }

        const subjectList = getList<Subject>(
          subjectResponse.data
        );

        setSubjects(subjectList);

        setDocuments(
          getList<Material>(managedResponse.data)
        );

        setTrashed(
          getList<Material>(trashResponse.data)
        );

        setSubjectId((previous) =>
          subjectList.some(
            (subject) =>
              String(subject.subject_id) === previous
          )
            ? previous
            : subjectList.length > 0
              ? String(subjectList[0].subject_id)
              : ""
        );
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Không tải được dữ liệu."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void load();

    return () => controller.abort();
  }, [teacher, token, reloadKey]);

  // ====================================================
  // [02] TÀI LIỆU THEO MÔN
  // ====================================================

  const selectedSubject = subjects.find(
    (subject) =>
      String(subject.subject_id) === subjectId
  );

  const activeInSubject = useMemo(
    () =>
      documents.filter(
        (doc) =>
          String(doc.subject_id) === subjectId
      ),
    [documents, subjectId]
  );

  const trashInSubject = useMemo(
    () =>
      trashed.filter(
        (doc) =>
          String(doc.subject_id) === subjectId
      ),
    [trashed, subjectId]
  );

  // ====================================================
  // [03] TÌM KIẾM VÀ LỌC
  // ====================================================

  const visibleDocuments = useMemo(() => {
    const keyword = query
      .trim()
      .toLocaleLowerCase("vi");

    const source =
      view === "trash"
        ? trashInSubject
        : activeInSubject;

    return source
      .filter((doc) => {
        const matchesName =
          !keyword ||
          doc.title
            .toLocaleLowerCase("vi")
            .includes(keyword);

        const matchesStatus =
          view === "trash" ||
          filter === "ALL" ||
          (filter === "READY" &&
            doc.review_status === "APPROVED" &&
            doc.status === "READY") ||
          (filter === "PENDING" &&
            doc.review_status === "PENDING") ||
          (filter === "REJECTED" &&
            doc.review_status === "REJECTED");

        return matchesName && matchesStatus;
      })
      .sort(
        (a, b) =>
          b.document_id - a.document_id
      );
  }, [
    query,
    filter,
    view,
    activeInSubject,
    trashInSubject,
  ]);

  // ====================================================
  // [04] MỞ PDF BẰNG JWT
  // ====================================================

  const openPdf = async (
    documentId: number
  ) => {
    if (
      openingId !== null ||
      busyId !== null
    ) {
      return;
    }

    const tab = window.open("", "_blank");

    if (tab) {
      tab.document.title = "Kdocument - PDF";
      tab.document.body.textContent =
        "Đang tải PDF...";
    }

    setOpeningId(documentId);
    setError("");

    try {
      const response = await fetch(
        `/api/documents/${documentId}/download`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (!response.ok) {
        const body: unknown = await response
          .json()
          .catch(() => null);

        const message =
          body &&
          typeof body === "object" &&
          "message" in body &&
          typeof body.message === "string"
            ? body.message
            : `Không mở được PDF (HTTP ${response.status}).`;

        throw new Error(message);
      }

      const url = URL.createObjectURL(
        await response.blob()
      );

      if (tab && !tab.closed) {
        tab.location.href = url;
      } else {
        const link =
          document.createElement("a");

        link.href = url;
        link.download =
          `Kdocument-${documentId}.pdf`;

        document.body.append(link);
        link.click();
        link.remove();
      }

      window.setTimeout(
        () => URL.revokeObjectURL(url),
        120000
      );
    } catch (err) {
      if (tab && !tab.closed) {
        tab.close();
      }

      setError(
        err instanceof Error
          ? err.message
          : "Không mở được PDF."
      );
    } finally {
      setOpeningId(null);
    }
  };

  // ====================================================
  // [05] XÓA MỀM TÀI LIỆU
  // ====================================================

  const deleteMaterial = async (
    doc: Material
  ) => {
    if (
      busyId !== null ||
      confirmDeleteId !== doc.document_id
    ) {
      return;
    }

    setBusyId(doc.document_id);
    setError("");
    setNotice("");

    try {
      const response =
        await apiRequest<ApiResponse>(
          `/documents/${doc.document_id}`,
          {
            token,
            method: "DELETE",
          }
        );

      if (!response.success) {
        throw new Error(
          response.message ||
            "Không thể xóa tài liệu."
        );
      }

      setConfirmDeleteId(null);

      setNotice(
        `Đã chuyển “${doc.title}” vào thùng rác. Có thể khôi phục sau.`
      );

      refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Xóa tài liệu thất bại."
      );
    } finally {
      setBusyId(null);
    }
  };

  // ====================================================
  // [06] KHÔI PHỤC TÀI LIỆU
  // ====================================================

  const restoreMaterial = async (
    doc: Material
  ) => {
    if (busyId !== null) return;

    setBusyId(doc.document_id);
    setError("");
    setNotice("");

    try {
      const response =
        await apiRequest<ApiResponse>(
          `/documents/${doc.document_id}/restore`,
          {
            token,
            method: "PATCH",
          }
        );

      if (!response.success) {
        throw new Error(
          response.message ||
            "Không thể khôi phục tài liệu."
        );
      }

      setNotice(
        `Đã khôi phục “${doc.title}”. Tài liệu chuyển sang chờ duyệt lại.`
      );

      refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Khôi phục thất bại."
      );
    } finally {
      setBusyId(null);
    }
  };

  // ====================================================
  // [07] KIỂM TRA VAI TRÒ
  // ====================================================

  if (!teacher) {
    return (
      <section className="kd-documents">
        <p className="kd-documents__error">
          Chỉ giảng viên được quản lý
          học liệu theo môn.
        </p>
      </section>
    );
  }

  // ====================================================
  // [08] GIAO DIỆN CHÍNH
  // ====================================================

  return (
    <section className="kd-documents">
      <div className="kd-documents__header">
        <div>
          <div className="kd-documents__eyebrow">
            KDOCUMENT LMS · DAY22
          </div>

          <h2>Học liệu theo môn</h2>

          <p>
            Chọn môn, sửa thông tin, xóa mềm
            hoặc khôi phục học liệu.
          </p>
        </div>

        <button
          type="button"
          className="kd-documents__secondary"
          onClick={refresh}
          disabled={
            loading || busyId !== null
          }
        >
          <span className="material-symbols-outlined">
            refresh
          </span>
          Làm mới
        </button>
      </div>

      {notice && (
        <p
          className="kd-documents__notice"
          role="status"
        >
          {notice}
        </p>
      )}

      {error && (
        <p
          className="kd-documents__error"
          role="alert"
        >
          {error}
        </p>
      )}

      {loading && (
        <p className="kd-documents__hint">
          Đang tải môn học và tài liệu...
        </p>
      )}

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 18,
          alignItems: "flex-start",
        }}
      >
        {/* ============================================ */}
        {/* DANH SÁCH MÔN PHỤ TRÁCH */}
        {/* ============================================ */}

        <aside
          className="kd-documents__panel"
          style={{
            flex: "1 1 220px",
            maxWidth: 320,
            minWidth: 0,
          }}
        >
          <h3>
            <span className="material-symbols-outlined">
              school
            </span>
            Môn phụ trách
          </h3>

          {!loading &&
            subjects.length === 0 && (
              <p className="kd-documents__empty">
                Chưa được phân công môn học nào.
              </p>
            )}

          <div
            style={{
              display: "grid",
              gap: 8,
            }}
          >
            {subjects.map((subject) => {
              const active =
                String(subject.subject_id) ===
                subjectId;

              const count =
                documents.filter(
                  (doc) =>
                    doc.subject_id ===
                    subject.subject_id
                ).length;

              const deletedCount =
                trashed.filter(
                  (doc) =>
                    doc.subject_id ===
                    subject.subject_id
                ).length;

              return (
                <button
                  key={subject.subject_id}
                  type="button"
                  disabled={
                    loading || busyId !== null
                  }
                  aria-pressed={active}
                  onClick={() => {
                    setSubjectId(
                      String(subject.subject_id)
                    );

                    setQuery("");
                    setFilter("ALL");
                    setConfirmDeleteId(null);
                  }}
                  style={{
                    textAlign: "left",
                    padding: 12,
                    borderRadius: 10,
                    cursor: "pointer",
                    border: active
                      ? "1px solid #2563eb"
                      : "1px solid #dce3ed",
                    background: active
                      ? "#eff6ff"
                      : "#fff",
                    color: "#1f2937",
                    display: "grid",
                    gap: 4,
                  }}
                >
                  <strong>
                    {subject.subject_code}
                  </strong>

                  <span
                    style={{
                      fontSize: 13,
                    }}
                  >
                    {subject.subject_name}
                  </span>

                  <small
                    style={{
                      color: "#64748b",
                    }}
                  >
                    {count} tài liệu ·{" "}
                    {deletedCount} trong thùng rác
                  </small>
                </button>
              );
            })}
          </div>
        </aside>

        {/* ============================================ */}
        {/* TÀI LIỆU CỦA MÔN ĐANG CHỌN */}
        {/* ============================================ */}

        <div
          className="kd-documents__panel"
          style={{
            flex: "3 1 420px",
            minWidth: 0,
          }}
        >
          <div className="kd-documents__panel-heading">
            <div>
              <h3>
                <span className="material-symbols-outlined">
                  folder_open
                </span>

                {selectedSubject
                  ? selectedSubject.subject_name
                  : "Tài liệu của môn học"}
              </h3>

              <p className="kd-documents__hint">
                {selectedSubject
                  ? `${selectedSubject.subject_code} · ${activeInSubject.length} đang dùng · ${trashInSubject.length} đã xóa`
                  : "Chọn môn học ở bên trái."}
              </p>
            </div>
          </div>

          {/* ========================================== */}
          {/* TAB HỌC LIỆU / THÙNG RÁC */}
          {/* ========================================== */}

          <div
            style={{
              display: "flex",
              gap: 8,
              flexWrap: "wrap",
              marginBottom: 14,
            }}
          >
            <button
              type="button"
              className={
                view === "active"
                  ? "kd-documents__primary"
                  : "kd-documents__secondary"
              }
              aria-pressed={
                view === "active"
              }
              onClick={() => {
                setView("active");
                setConfirmDeleteId(null);
              }}
            >
              Học liệu ({activeInSubject.length})
            </button>

            <button
              type="button"
              className={
                view === "trash"
                  ? "kd-documents__primary"
                  : "kd-documents__secondary"
              }
              aria-pressed={
                view === "trash"
              }
              onClick={() => {
                setView("trash");
                setConfirmDeleteId(null);
              }}
            >
              <span className="material-symbols-outlined">
                delete
              </span>
              Thùng rác ({trashInSubject.length})
            </button>
          </div>

          {/* ========================================== */}
          {/* TÌM KIẾM / LỌC */}
          {/* ========================================== */}

          <div className="kd-documents__form">
            <label className="kd-documents__field">
              <span>Tìm tài liệu</span>

              <input
                value={query}
                onChange={(event) =>
                  setQuery(event.target.value)
                }
                placeholder="Nhập tên tài liệu..."
                disabled={
                  !selectedSubject || loading
                }
              />
            </label>

            {view === "active" && (
              <label className="kd-documents__field">
                <span>Trạng thái</span>

                <select
                  value={filter}
                  onChange={(event) =>
                    setFilter(
                      event.target.value as Filter
                    )
                  }
                  disabled={
                    !selectedSubject || loading
                  }
                >
                  <option value="ALL">
                    Tất cả
                  </option>

                  <option value="READY">
                    Đã duyệt · READY
                  </option>

                  <option value="PENDING">
                    Chờ duyệt
                  </option>

                  <option value="REJECTED">
                    Đã từ chối
                  </option>
                </select>
              </label>
            )}
          </div>

          {!loading &&
            selectedSubject &&
            visibleDocuments.length === 0 && (
              <p className="kd-documents__empty">
                {view === "trash"
                  ? "Thùng rác của môn này đang trống."
                  : "Không có tài liệu phù hợp."}
              </p>
            )}

          {/* ========================================== */}
          {/* DANH SÁCH TÀI LIỆU */}
          {/* ========================================== */}

          <div
            style={{
              display: "grid",
              gap: 12,
              marginTop: 14,
            }}
          >
            {!loading &&
              visibleDocuments.map((doc) => (
                <article
                  key={doc.document_id}
                  style={{
                    padding: 16,
                    border:
                      "1px solid #e2e8f0",
                    borderRadius: 12,
                    background: "#fff",
                    minWidth: 0,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      gap: 12,
                      alignItems: "flex-start",
                      flexWrap: "wrap",
                    }}
                  >
                    <span
                      className="material-symbols-outlined"
                      style={{
                        color: "#d14c51",
                        fontSize: 29,
                      }}
                    >
                      picture_as_pdf
                    </span>

                    <div
                      style={{
                        flex: "1 1 220px",
                        minWidth: 0,
                        display: "grid",
                        gap: 6,
                      }}
                    >
                      <strong
                        style={{
                          overflowWrap: "anywhere",
                        }}
                      >
                        {doc.title}
                      </strong>

                      <small>
                        #{doc.document_id}
                        {" · "}
                        {doc.visibility === "PUBLIC"
                          ? "Công khai"
                          : "Theo môn"}
                      </small>

                      {view === "trash" ? (
                        <small
                          style={{
                            color: "#b9384a",
                          }}
                        >
                          Đã xóa:{" "}
                          {dateText(doc.deleted_at)}
                        </small>
                      ) : (
                        <>
                          <span className="kd-documents__state">
                            {reviewLabel(doc)}
                          </span>

                          {doc.review_status ===
                            "REJECTED" &&
                            doc.rejection_reason && (
                              <small
                                style={{
                                  color: "#b9384a",
                                }}
                              >
                                Lý do từ chối:{" "}
                                {doc.rejection_reason}
                              </small>
                            )}
                        </>
                      )}
                    </div>

                    {/* NÚT XEM / KHÔI PHỤC */}

                    {view === "trash" ? (
                      <button
                        type="button"
                        className="kd-documents__primary"
                        disabled={busyId !== null}
                        onClick={() =>
                          void restoreMaterial(doc)
                        }
                      >
                        {busyId === doc.document_id
                          ? "Đang khôi phục..."
                          : "Khôi phục"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="kd-documents__secondary"
                        disabled={
                          openingId !== null ||
                          busyId !== null
                        }
                        onClick={() =>
                          void openPdf(
                            doc.document_id
                          )
                        }
                      >
                        {openingId === doc.document_id
                          ? "Đang mở..."
                          : "Xem PDF"}
                      </button>
                    )}
                  </div>

                  {/* ================================== */}
                  {/* CHỈNH SỬA VÀ XÓA MỀM */}
                  {/* ================================== */}

                  {view === "active" && (
                    <>
                      <div
                        style={{
                          display: "flex",
                          gap: 10,
                          alignItems: "center",
                          flexWrap: "wrap",
                        }}
                      >
                        <div
                          style={{
                            flex: "1 1 220px",
                            minWidth: 0,
                          }}
                        >
                          <DocumentMetadataEditor
                            token={token}
                            documentId={
                              doc.document_id
                            }
                            disabled={
                              loading ||
                              busyId !== null
                            }
                            onSaved={refresh}
                          />
                        </div>

                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() =>
                            setConfirmDeleteId(
                              doc.document_id
                            )
                          }
                          style={{
                            border:
                              "1px solid #f0c5cc",
                            borderRadius: 9,
                            background: "#fff1f3",
                            color: "#b9384a",
                            padding: "10px 14px",
                            cursor: "pointer",
                            fontWeight: 600,
                          }}
                        >
                          Xóa tài liệu
                        </button>
                      </div>

                      {/* XÁC NHẬN TRƯỚC KHI XÓA */}

                      {confirmDeleteId ===
                        doc.document_id && (
                        <div
                          style={{
                            marginTop: 12,
                            padding: 12,
                            border:
                              "1px solid #f0c5cc",
                            borderRadius: 10,
                            background: "#fff7f7",
                          }}
                        >
                          <p
                            style={{
                              margin: "0 0 10px",
                            }}
                          >
                            Chuyển{" "}
                            <strong>
                              {doc.title}
                            </strong>{" "}
                            vào thùng rác?
                            Tài liệu sẽ không còn
                            truy cập được, nhưng
                            file PDF và dữ liệu
                            RAG chưa bị xóa vật lý.
                          </p>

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
                              disabled={
                                busyId !== null
                              }
                              onClick={() =>
                                setConfirmDeleteId(null)
                              }
                            >
                              Hủy
                            </button>

                            <button
                              type="button"
                              disabled={
                                busyId !== null
                              }
                              onClick={() =>
                                void deleteMaterial(doc)
                              }
                              style={{
                                border: 0,
                                borderRadius: 9,
                                background: "#b9384a",
                                color: "#fff",
                                padding:
                                  "10px 14px",
                                fontWeight: 700,
                                cursor: "pointer",
                              }}
                            >
                              {busyId ===
                              doc.document_id
                                ? "Đang xóa..."
                                : "Xác nhận xóa mềm"}
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </article>
              ))}
          </div>

          <p
            className="kd-documents__hint"
            style={{
              marginTop: 14,
            }}
          >
            {view === "trash"
              ? "Khôi phục tài liệu sẽ đưa trạng thái kiểm duyệt về PENDING. Cần duyệt lại trước khi công khai."
              : "Chỉnh sửa metadata cũng đưa tài liệu về chờ duyệt. Xóa mềm có thể khôi phục từ Thùng rác."}
          </p>
        </div>
      </div>
    </section>
  );
}
