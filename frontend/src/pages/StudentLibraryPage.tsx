
import { useEffect, useMemo, useState } from "react";
import { apiRequest } from "../services/api";
import PdfAnnotationReader from "../components/PdfAnnotationReader";
import "./DocumentsPage.css";
import StudentContributionsPanel from "./StudentContributionsPanel";

// ======================================================
// KDOCUMENT | DAY23
// STUDENT LIBRARY + PDF ANNOTATIONS + RAG HANDOFF
// ======================================================

interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data?: T;
}

interface LibraryDocument {
  document_id: number;
  subject_id: number | null;
  subject_code: string | null;
  subject_name: string | null;
  title: string;
  visibility: string;
  uploaded_role?: string | null;
  file_type?: string | null;
  file_size?: number | null;
  created_at?: string | null;
}

interface Props {
  token: string;
  role: string;
  onOpenAssistant: (documentId: number | null) => void;
}

// ======================================================
// HELPERS
// ======================================================

function formatSize(value?: number | null): string {
  const bytes = Number(value);

  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "PDF";
  }

  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatDate(value?: string | null): string {
  if (!value) return "—";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("vi-VN");
}

// ======================================================
// STUDENT LIBRARY
// ======================================================

export default function StudentLibraryPage({
  token,
  role,
  onOpenAssistant,
}: Props) {
  const isStudent = role === "STUDENT";

  const [documents, setDocuments] =
    useState<LibraryDocument[]>([]);

  const [tab, setTab] = useState<"library" | "contributions">("library");
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  const [query, setQuery] = useState("");
  const [subjectId, setSubjectId] = useState("ALL");

  const [sortMode, setSortMode] =
    useState<"NEWEST" | "NAME">("NEWEST");

  const [busyDownloadId, setBusyDownloadId] =
    useState<number | null>(null);

  // DAY23: Tài liệu đang được mở trong PDF Reader.
  const [readerDocument, setReaderDocument] =
    useState<LibraryDocument | null>(null);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // ====================================================
  // [01] LOAD TÀI LIỆU THEO QUYỀN
  // ====================================================

  useEffect(() => {
    if (!isStudent) {
      setLoading(false);
      return;
    }

    const controller = new AbortController();

    const load = async () => {
      setLoading(true);
      setError("");

      try {
        const response = await apiRequest<
          ApiResponse<LibraryDocument[]>
        >("/documents/accessible", {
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
              "Không tải được thư viện tài liệu."
          );
        }

        const validDocuments = response.data.filter(
          (doc) =>
            Number.isSafeInteger(
              Number(doc.document_id)
            ) &&
            Number(doc.document_id) > 0 &&
            typeof doc.title === "string"
        );

        setDocuments(validDocuments);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Không tải được học liệu."
          );

          setDocuments([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void load();

    return () => controller.abort();
  }, [token, isStudent, reloadKey]);

  // ====================================================
  // [02] DANH SÁCH MÔN
  // ====================================================

  const subjects = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        name: string;
        code: string;
      }
    >();

    for (const doc of documents) {
      const id =
        doc.subject_id == null
          ? "COMMON"
          : String(doc.subject_id);

      if (!map.has(id)) {
        map.set(id, {
          id,
          name:
            doc.subject_name ||
            (id === "COMMON"
              ? "Tài liệu dùng chung"
              : `Môn học #${id}`),

          code:
            doc.subject_code ||
            (id === "COMMON" ? "COMMON" : id),
        });
      }
    }

    return [...map.values()].sort((a, b) =>
      a.name.localeCompare(b.name, "vi")
    );
  }, [documents]);

  // ====================================================
  // [03] TÌM KIẾM, LỌC, SẮP XẾP
  // ====================================================

  const filteredDocuments = useMemo(() => {
    const keyword = query
      .trim()
      .toLocaleLowerCase("vi");

    return documents
      .filter((doc) => {
        const currentSubject =
          doc.subject_id == null
            ? "COMMON"
            : String(doc.subject_id);

        const matchesSubject =
          subjectId === "ALL" ||
          currentSubject === subjectId;

        const searchable = [
          doc.title,
          doc.subject_code || "",
          doc.subject_name || "",
        ]
          .join(" ")
          .toLocaleLowerCase("vi");

        return (
          matchesSubject &&
          (!keyword || searchable.includes(keyword))
        );
      })
      .sort((a, b) => {
        if (sortMode === "NAME") {
          return a.title.localeCompare(b.title, "vi");
        }

        const timeA = a.created_at
          ? new Date(a.created_at).getTime()
          : 0;

        const timeB = b.created_at
          ? new Date(b.created_at).getTime()
          : 0;

        return (
          (Number.isFinite(timeB) ? timeB : 0) -
            (Number.isFinite(timeA) ? timeA : 0) ||
          b.document_id - a.document_id
        );
      });
  }, [documents, query, subjectId, sortMode]);

  // ====================================================
  // [04] TẢI PDF GỐC
  // ====================================================

  const downloadPdf = async (doc: LibraryDocument) => {
    if (busyDownloadId !== null) return;

    setBusyDownloadId(doc.document_id);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/documents/${doc.document_id}/download`,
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

        let message =
          `Không tải được PDF (HTTP ${response.status}).`;

        if (
          body &&
          typeof body === "object" &&
          "message" in body &&
          typeof body.message === "string"
        ) {
          message = body.message;
        }

        throw new Error(message);
      }

      const blob = await response.blob();

      const url = URL.createObjectURL(
        new Blob([blob], {
          type: "application/pdf",
        })
      );

      const link = document.createElement("a");

      link.href = url;
      link.download =
        `Kdocument-${doc.document_id}.pdf`;

      document.body.appendChild(link);
      link.click();
      link.remove();

      window.setTimeout(
        () => URL.revokeObjectURL(url),
        120000
      );

      setNotice(
        `Đã yêu cầu tải “${doc.title}”.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải tài liệu."
      );
    } finally {
      setBusyDownloadId(null);
    }
  };

  // ====================================================
  // [05] KIỂM TRA VAI TRÒ
  // ====================================================

  if (!isStudent) {
    return (
      <section className="kd-documents">
        <p className="kd-documents__error">
          Trang thư viện này dành cho sinh viên.
        </p>
      </section>
    );
  }

  // ====================================================
  // [06] GIAO DIỆN
  // ====================================================

  return (
    <section className="kd-documents">
      {/* ============================================== */}
      {/* HEADER */}
      {/* ============================================== */}

      <div className="kd-documents__header">
        <div>
          <div className="kd-documents__eyebrow">
            KDOCUMENT LMS
          </div>

          <h2>Thư viện tài liệu</h2>

          <p>
            Khám phá tài liệu công khai, đã duyệt và
            sẵn sàng phục vụ học tập.
          </p>
        </div>

        <button
          type="button"
          className="kd-documents__secondary"
          disabled={
            loading || busyDownloadId !== null
          }
          onClick={() =>
            setReloadKey((value) => value + 1)
          }
        >
          <span className="material-symbols-outlined">
            refresh
          </span>
          Làm mới
        </button>
      </div>

      {error && (
        <p
          className="kd-documents__error"
          role="alert"
        >
          {error}
        </p>
      )}

      {notice && (
        <p
          className="kd-documents__notice"
          role="status"
        >
          {notice}
        </p>
      )}

      <div className="kd-contributions__tabs">
        <button type="button" className={tab === "library" ? "kd-documents__primary" : "kd-documents__secondary"} onClick={() => { setTab("library"); setReloadKey(v => v + 1); }}>Khám phá tài liệu</button>
        <button type="button" className={tab === "contributions" ? "kd-documents__primary" : "kd-documents__secondary"} onClick={() => setTab("contributions")}>Đóng góp của tôi</button>
      </div>
      {tab === "contributions" ? <StudentContributionsPanel token={token} onReady={(_id, title) => {
        setTab("library"); setSubjectId("ALL");
        setQuery(title); setReloadKey(v => v + 1);
      }}/> : <>
      {/* ============================================== */}
      {/* THỐNG KÊ */}
      {/* ============================================== */}

      <div
        style={{
          display: "grid",
          gridTemplateColumns:
            "repeat(auto-fit, minmax(170px, 1fr))",
          gap: 12,
          marginBottom: 18,
        }}
      >
        <div
          className="kd-documents__panel"
          style={{ margin: 0 }}
        >
          <small style={{ color: "#737085" }}>
            Tài liệu công khai
          </small>

          <div
            style={{
              fontSize: 23,
              fontWeight: 750,
              marginTop: 5,
            }}
          >
            {documents.length}
          </div>
        </div>

        <div
          className="kd-documents__panel"
          style={{ margin: 0 }}
        >
          <small style={{ color: "#737085" }}>
            Môn học có tài liệu
          </small>

          <div
            style={{
              fontSize: 23,
              fontWeight: 750,
              marginTop: 5,
            }}
          >
            {subjects.length}
          </div>
        </div>
      </div>

      {/* ============================================== */}
      {/* BỘ LỌC */}
      {/* ============================================== */}

      <div className="kd-documents__panel">
        <div className="kd-documents__panel-heading">
          <div>
            <h3>
              <span className="material-symbols-outlined">
                search
              </span>
              Tìm kiếm học liệu
            </h3>

            <p className="kd-documents__hint">
              Tìm theo tên tài liệu, mã môn hoặc tên môn.
            </p>
          </div>
        </div>

        <div
          className="kd-documents__form"
          style={{
            gridTemplateColumns:
              "repeat(auto-fit, minmax(200px, 1fr))",
          }}
        >
          <label className="kd-documents__field">
            <span>Tên tài liệu hoặc môn học</span>

            <input
              type="search"
              value={query}
              onChange={(event) =>
                setQuery(event.target.value)
              }
              placeholder="Nhập nội dung cần tìm..."
              disabled={loading}
            />
          </label>

          <label className="kd-documents__field">
            <span>Môn học</span>

            <select
              value={subjectId}
              disabled={loading}
              onChange={(event) =>
                setSubjectId(event.target.value)
              }
            >
              <option value="ALL">
                Tất cả môn học
              </option>

              {subjects.map((subject) => (
                <option
                  key={subject.id}
                  value={subject.id}
                >
                  {subject.code} · {subject.name}
                </option>
              ))}
            </select>
          </label>

          <label className="kd-documents__field">
            <span>Sắp xếp</span>

            <select
              value={sortMode}
              disabled={loading}
              onChange={(event) =>
                setSortMode(
                  event.target.value as
                    | "NEWEST"
                    | "NAME"
                )
              }
            >
              <option value="NEWEST">
                Mới nhất
              </option>

              <option value="NAME">
                Theo tên A–Z
              </option>
            </select>
          </label>
        </div>
      </div>

      {/* ============================================== */}
      {/* DANH SÁCH TÀI LIỆU */}
      {/* ============================================== */}

      <div className="kd-documents__panel">
        <div className="kd-documents__panel-heading">
          <div>
            <h3>
              <span className="material-symbols-outlined">
                library_books
              </span>
              Học liệu hiện có
            </h3>

            <p className="kd-documents__hint">
              Chỉ hiển thị tài liệu được phép xem.
            </p>
          </div>

          <span className="kd-documents__count">
            {filteredDocuments.length} tài liệu
          </span>
        </div>

        {loading && (
          <p className="kd-documents__hint">
            Đang tải thư viện...
          </p>
        )}

        {!loading &&
          !error &&
          filteredDocuments.length === 0 && (
            <p className="kd-documents__empty">
              Chưa có tài liệu phù hợp.
            </p>
          )}

        {!loading && !error && (
          <div
            style={{
              display: "grid",

              // DAY23: Hai thẻ rộng trên một hàng.
              gridTemplateColumns:
                "repeat(auto-fit, minmax(min(100%, 430px), 1fr))",

              gap: 14,
              marginTop: 14,
            }}
          >
            {filteredDocuments.map((doc) => (
              <article
                key={doc.document_id}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                  padding: 16,
                  border: "1px solid #e9e6f1",
                  borderRadius: 13,
                  background: "#fff",
                  minWidth: 0,
                }}
              >
                {/* TRẠNG THÁI */}

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <span
                    className="material-symbols-outlined"
                    style={{
                      color: "#7957bd",
                      fontSize: 28,
                    }}
                  >
                    picture_as_pdf
                  </span>

                  <span
                    style={{
                      fontSize: 11,
                      color: "#25834e",
                      fontWeight: 650,
                    }}
                  >
                    Công khai · Sẵn sàng
                  </span>
                </div>

                {/* TÊN */}

                <strong
                  style={{
                    fontSize: 14,
                    lineHeight: 1.5,
                    overflowWrap: "anywhere",
                  }}
                >
                  {doc.title}
                </strong>
                <small style={{color:"#7957bd"}}>{doc.uploaded_role === "STUDENT" ? "Sinh viên đóng góp" : doc.uploaded_role === "TEACHER" ? "Giảng viên đăng" : doc.uploaded_role === "ADMIN" ? "Quản trị viên đăng" : "Học liệu hiện có"}</small>

                {/* METADATA */}

                <div
                  style={{
                    display: "grid",
                    gap: 5,
                    color: "#6b6880",
                    fontSize: 12,
                  }}
                >
                  <span>
                    <span
                      className="material-symbols-outlined"
                      style={{
                        fontSize: 15,
                        verticalAlign: "middle",
                        marginRight: 5,
                      }}
                    >
                      school
                    </span>

                    {doc.subject_name ||
                      "Tài liệu dùng chung"}
                  </span>

                  {doc.subject_code && (
                    <span>
                      Mã môn: {doc.subject_code}
                    </span>
                  )}

                  <span>
                    {formatSize(doc.file_size)} ·{" "}
                    {formatDate(doc.created_at)}
                  </span>
                </div>

                <div style={{ flex: 1 }} />

                {/* ================================== */}
                {/* CÁC NÚT THAO TÁC */}
                {/* ================================== */}

                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 8,
                    marginTop: 7,
                  }}
                >
                  {/* DAY23 - TRÌNH ĐỌC PDF MỚI */}

                  <button
                    type="button"
                    className="kd-documents__secondary"
                    disabled={busyDownloadId !== null}
                    onClick={() =>
                      setReaderDocument(doc)
                    }
                  >
                    <span
                      className="material-symbols-outlined"
                      style={{ fontSize: 16 }}
                    >
                      menu_book
                    </span>
                    Đọc PDF
                  </button>

                  {/* TẢI FILE GỐC */}

                  <button
                    type="button"
                    className="kd-documents__primary"
                    disabled={busyDownloadId !== null}
                    onClick={() =>
                      void downloadPdf(doc)
                    }
                  >
                    {busyDownloadId === doc.document_id
                      ? "Đang tải..."
                      : "Tải xuống"}
                  </button>

                  {/* HỎI AI - GIỮ NGUYÊN DAY23 */}

                  <button
                    type="button"
                    className="kd-documents__secondary"
                    disabled={busyDownloadId !== null}
                    onClick={() =>
                      onOpenAssistant(doc.document_id)
                    }
                  >
                    <span
                      className="material-symbols-outlined"
                      style={{ fontSize: 16 }}
                    >
                      auto_awesome
                    </span>
                    Hỏi AI
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}

        {/* MỞ TRỢ LÝ AI CHUNG */}

        <div
          style={{
            borderTop: "1px solid #eeeaf5",
            paddingTop: 16,
            marginTop: 18,
          }}
        >
          <p className="kd-documents__hint">
            Muốn hỏi đáp dựa trên tài liệu? Mở trợ lý AI
            và chọn tên tài liệu trong danh sách nguồn.
          </p>

          <button
            type="button"
            className="kd-documents__secondary"
            onClick={() => onOpenAssistant(null)}
          >
            <span className="material-symbols-outlined">
              auto_awesome
            </span>

            Mở trợ lý Kdocument AI
          </button>
        </div>
      </div>

      {/* ============================================== */}
      {/* DAY23 - TRÌNH ĐỌC PDF + ANNOTATION */}
      {/* ============================================== */}

      </>}
      {readerDocument && (
        <PdfAnnotationReader
          token={token}
          documentId={readerDocument.document_id}
          title={readerDocument.title}
          onClose={() =>
            setReaderDocument(null)
          }
        />
      )}
    </section>
  );
}
