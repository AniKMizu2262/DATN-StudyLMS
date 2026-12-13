import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiRequest } from "../services/api";
import "./StudentContributionsPanel.css";
import LibraryCategorySelect from "../components/LibraryCategorySelect";

type Subject = {
  subject_id: number;
  subject_code: string;
  subject_name: string;
};

type EnrolledClass = {
  class_id: number;
  subject_id: number;
  subject_code: string;
  subject_name: string;
  class_name: string;
  status: string;
};

type Contribution = {
  document_id: number;
  title: string;
  subject_name: string | null;
  review_status: string;
  status: string;
  visibility: string;
  rejection_reason: string | null;
  contribution_note: string | null;
  created_at: string;
};

type Response<T> = {
  success: boolean;
  data: T;
  message?: string;
};

const MAX_SIZE = 200 * 1024 * 1024;

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Không thể thực hiện yêu cầu.";

const getContributionState = (document: Contribution) => {
  if (document.review_status === "REJECTED") return "Đã từ chối";
  if (document.review_status === "PENDING") return "Chờ kiểm duyệt";

  if (document.visibility === "PRIVATE") {
    return document.status === "READY"
      ? "Đã duyệt · Phạm vi lớp"
      : "Đã duyệt · Chờ xử lý RAG";
  }

  if (document.status === "READY") return "Đã duyệt · Có trong thư viện";
  if (document.status === "FAILED") return "Đã duyệt · Xử lý lỗi";
  return "Đã duyệt · Chờ xử lý RAG";
};

function uniqueEnrolledSubjects(classes: EnrolledClass[]): Subject[] {
  const bySubject = new Map<number, Subject>();

  for (const enrolledClass of classes) {
    const subjectId = Number(enrolledClass.subject_id);

    if (
      Number.isSafeInteger(subjectId) &&
      subjectId > 0 &&
      !bySubject.has(subjectId)
    ) {
      bySubject.set(subjectId, {
        subject_id: subjectId,
        subject_code: enrolledClass.subject_code,
        subject_name: enrolledClass.subject_name,
      });
    }
  }

  return [...bySubject.values()].sort((a, b) =>
    `${a.subject_code} ${a.subject_name}`.localeCompare(
      `${b.subject_code} ${b.subject_name}`,
      "vi"
    )
  );
}

export default function StudentContributionsPanel({
  token,
  onReady,
}: {
  token: string;
  onReady: (id: number, title: string) => void;
}) {
  const [rows, setRows] = useState<Contribution[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [classListError, setClassListError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [kind, setKind] = useState("REFERENCE");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();

    setLoading(true);
    setError("");
    setClassListError("");

    Promise.allSettled([
      apiRequest<Response<Contribution[]>>(
        "/documents/my-contributions",
        { token, signal: controller.signal }
      ),
      // Chỉ lấy các lớp mà tài khoản sinh viên hiện tại đã tham gia.
      // Không dùng GET /subjects vì endpoint đó trả về danh sách môn toàn hệ thống.
      apiRequest<Response<EnrolledClass[]>>(
        "/classes/mine",
        { token, signal: controller.signal }
      ),
    ])
      .then(([contributionResult, classResult]) => {
        if (controller.signal.aborted) return;

        if (contributionResult.status === "fulfilled" &&
            contributionResult.value.success) {
          setRows(contributionResult.value.data);
        } else {
          const reason =
            contributionResult.status === "rejected"
              ? contributionResult.reason
              : new Error("Không thể tải lịch sử đóng góp.");
          setError(errorMessage(reason));
        }

        if (classResult.status === "fulfilled" && classResult.value.success) {
          setSubjects(uniqueEnrolledSubjects(classResult.value.data));
        } else {
          setSubjects([]);
          setClassListError(
            "Không thể tải danh sách lớp đã tham gia. Tạm thời chỉ hiển thị lựa chọn tài liệu dùng chung."
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [token, reload]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (busy || loading) return;

    setError("");
    setNotice("");

    if (!title.trim()) {
      setError("Vui lòng nhập tên tài liệu.");
      return;
    }

    if (!file || !/\.pdf$/i.test(file.name)) {
      setError(
        "Thư viện chỉ nhận PDF. Hãy chuyển tài liệu Office sang PDF trước khi gửi."
      );
      return;
    }

    if (file.size <= 0 || file.size > MAX_SIZE) {
      setError("PDF phải có dung lượng từ 1 byte đến 200 MB.");
      return;
    }

    // Nếu người dùng chọn môn, môn đó phải nằm trong danh sách lớp của mình.
    const selectedSubjectId = subject ? Number(subject) : null;
    if (
      selectedSubjectId !== null &&
      !subjects.some((item) => item.subject_id === selectedSubjectId)
    ) {
      setError("Môn học đã chọn không thuộc lớp bạn tham gia. Vui lòng tải lại.");
      return;
    }

    const body = new FormData();
    body.append("title", title.trim());
    body.append("file", file);

    if (subject) {
      body.append("subject_id", subject);
    } else {
      const category = new FormData(event.currentTarget).get("category_id");
      if (typeof category === "string" && category) {
        body.append("category_id", category);
      }
    }

    body.append("document_type", kind);
    body.append("source_type", "SUPPLEMENTARY");
    body.append("visibility", "PRIVATE");
    body.append("contribution_note", note.trim());

    setBusy(true);

    try {
      const response = await apiRequest<
        Response<{ document_id: number; review_status: string }>
      >("/documents/upload", {
        method: "POST",
        token,
        body,
      });

      if (!response.success || response.data.review_status !== "PENDING") {
        throw new Error("Không xác nhận được trạng thái đóng góp.");
      }

      setTitle("");
      setSubject("");
      setKind("REFERENCE");
      setNote("");
      setFile(null);

      if (input.current) input.current.value = "";

      setShowForm(false);
      setNotice(
        subject
          ? "Đã gửi tài liệu môn học. Giảng viên phụ trách môn sẽ kiểm duyệt trước khi tài liệu được chia sẻ."
          : "Đã gửi tài liệu dùng chung. ADMIN sẽ kiểm duyệt trước khi tài liệu được đưa vào thư viện."
      );

      setReload((value) => value + 1);
    } catch (sendError) {
      setError(errorMessage(sendError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="kd-documents__panel kd-contributions">
      <div className="kd-documents__panel-heading">
        <div>
          <h3>Đóng góp của tôi</h3>
          <p className="kd-documents__hint">
            Chia sẻ tài liệu học tập với thư viện Kdocument. Mọi đóng góp đều
            được kiểm duyệt trước khi sử dụng.
          </p>
        </div>

        <div className="kd-contributions__actions">
          <button
            type="button"
            className="kd-documents__secondary"
            disabled={busy || loading}
            onClick={() => setReload((value) => value + 1)}
          >
            Làm mới
          </button>
          <button
            type="button"
            className="kd-documents__primary"
            disabled={busy || loading}
            onClick={() => setShowForm((value) => !value)}
          >
            {showForm ? "Ẩn biểu mẫu" : "+ Đóng góp tài liệu"}
          </button>
        </div>
      </div>

      {error && <p role="alert" className="kd-documents__error">{error}</p>}
      {notice && <p role="status" className="kd-documents__notice">{notice}</p>}

      {showForm && (
        <form className="kd-contributions__form" onSubmit={send}>
          <div className="kd-contributions__form-intro">
            <strong>Thông tin tài liệu</strong>
            <span>
              Các trường có dấu <b>*</b> là bắt buộc.
            </span>
          </div>

          <label>
            <span className="kd-contributions__label-text">
              Tên tài liệu <span className="kd-contributions__required">*</span>
            </span>
            <input
              required
              maxLength={255}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              disabled={busy}
              placeholder="Ví dụ: Giáo trình Cơ sở dữ liệu"
            />
          </label>

          <label>
            Phạm vi đóng góp
            <select
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              disabled={busy || Boolean(classListError)}
            >
              <option value="">Tài liệu dùng chung · ADMIN kiểm duyệt</option>
              {subjects.map((item) => (
                <option key={item.subject_id} value={item.subject_id}>
                  {item.subject_code} — {item.subject_name}
                </option>
              ))}
            </select>
            {classListError ? (
              <small className="kd-contributions__field-note kd-contributions__field-note--warning">
                {classListError}
              </small>
            ) : subjects.length === 0 ? (
              <small className="kd-contributions__field-note">
                Bạn chưa tham gia lớp học nào. Hiện tại bạn có thể đóng góp tài liệu dùng chung.
              </small>
            ) : (
              <small className="kd-contributions__field-note">
                Chỉ hiển thị môn học thuộc các lớp bạn đã tham gia.
              </small>
            )}
          </label>

          {!subject && (
            <label>
              Lĩnh vực
              <LibraryCategorySelect token={token} disabled={busy} />
            </label>
          )}

          <label>
            Loại tài liệu
            <select
              value={kind}
              onChange={(event) => setKind(event.target.value)}
              disabled={busy}
            >
              <option value="REFERENCE">Tài liệu tham khảo</option>
              <option value="LECTURE">Bài giảng</option>
              <option value="QUESTION_BANK">Ngân hàng câu hỏi</option>
              <option value="EXAM">Đề thi</option>
              <option value="OTHER">Khác</option>
            </select>
          </label>

          <label>
            Giới thiệu và nguồn tài liệu
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={2000}
              rows={3}
              disabled={busy}
              placeholder="Có thể ghi tác giả, nguồn tham khảo, nội dung hoặc quyền chia sẻ..."
            />
            <small className="kd-contributions__field-note">
              Tối đa 2.000 ký tự · {note.length}/2000
            </small>
          </label>

          <label>
            <span className="kd-contributions__label-text">
              File PDF <span className="kd-contributions__required">*</span>
            </span>
            <input
              ref={input}
              type="file"
              accept=".pdf,application/pdf"
              required
              onChange={(event) => setFile(event.target.files?.[0] || null)}
              disabled={busy}
            />
            <small className="kd-contributions__field-note">
              Chỉ hỗ trợ định dạng PDF, dung lượng tối đa 200 MB.
            </small>
          </label>

          <div className="kd-contributions__review-info">
            <strong>Quy trình kiểm duyệt</strong>
            <p>
              {subject
                ? "Tài liệu theo môn học sẽ được giảng viên phụ trách kiểm duyệt."
                : "Tài liệu dùng chung sẽ được ADMIN kiểm duyệt."}
              {" "}Tài liệu chỉ được đưa vào phạm vi chia sẻ sau khi được phê duyệt.
            </p>
          </div>

          <div className="kd-contributions__actions kd-contributions__form-actions">
            <button
              type="button"
              className="kd-documents__secondary"
              disabled={busy}
              onClick={() => setShowForm(false)}
            >
              Hủy
            </button>
            <button
              type="submit"
              className="kd-documents__primary"
              disabled={busy || !file || !title.trim()}
            >
              {busy ? "Đang gửi..." : "Gửi đóng góp"}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p>Đang tải đóng góp...</p>
      ) : rows.length === 0 ? (
        <p className="kd-documents__hint">Bạn chưa đóng góp tài liệu nào.</p>
      ) : null}

      <div className="kd-contributions__list">
        {rows.map((document) => (
          <article className="kd-contributions__item" key={document.document_id}>
            <div>
              <strong>{document.title}</strong>
              <p>
                {document.subject_name || "Tài liệu dùng chung"}
                {" · "}
                {new Date(document.created_at).toLocaleDateString("vi-VN")}
              </p>
              <span
                className={`kd-contributions__state kd-contributions__state--${document.review_status.toLowerCase()}`}
              >
                {getContributionState(document)}
              </span>
              {document.rejection_reason && (
                <p role="note" className="kd-contributions__rejection">
                  Lý do từ chối: {document.rejection_reason}
                </p>
              )}
            </div>

            {document.review_status === "APPROVED" &&
              document.status === "READY" &&
              document.visibility === "PUBLIC" && (
                <button
                  type="button"
                  className="kd-documents__secondary"
                  onClick={() => onReady(document.document_id, document.title)}
                >
                  Tìm trong thư viện
                </button>
              )}
          </article>
        ))}
      </div>
    </div>
  );
}
