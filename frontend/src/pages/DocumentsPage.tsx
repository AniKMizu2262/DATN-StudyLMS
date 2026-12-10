import LibraryCategorySelect from "../components/LibraryCategorySelect"; // DAY32 LIBRARY CATEGORY

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { createPortal } from "react-dom";
import PdfAnnotationReader from "../components/PdfAnnotationReader";
import CourseMaterialsPage from "./CourseMaterialsPage";
import { confirmAction } from "../components/confirmAction";
import "./TeacherDocuments.css";
import { apiRequest } from "../services/api";
import "./DocumentsPage.css";

// ======================================================
// KDOCUMENT | DAY22
// DOCUMENT MANAGEMENT + REVIEW + RAG + LIBRARY
// ======================================================

type Visibility = "PUBLIC" | "COURSE";

interface ApiResponse<T = unknown> {
  success: boolean;
  message?: string;
  data?: T;
}

interface Subject {
  subject_id: number;
  subject_code: string;
  subject_name: string;
}

interface DocumentItem {
  document_id: number;
  title: string;
  subject_id: number | null;
  subject_code?: string | null;
  subject_name?: string | null;
  visibility?: string;
  status: string;
  review_status: string;
  created_at?: string | null;
  deleted_at?: string | null;
  reviewed_at?: string | null;
  rejection_reason?: string | null;
  uploader_name?: string | null;
  contribution_note?: string | null;
  uploaded_role?: string | null;
}

interface UploadResult {
  document_id: number;
  title: string;
  status: string;
  review_status: string;
}

interface ProcessResult {
  status: string;
  preview_status?: string;
  already_ready?: boolean;
}

interface Props {
  token: string;
  role: string;
  mode: "documents" | "review";
  embedded?: boolean; // DAY32 STAFF LIBRARY
  onEmbeddedBusyChange?: (busy: boolean) => void;
}

const MAX_PDF_SIZE = 200 * 1024 * 1024;
const MAX_REASON_LENGTH = 500;

const COMMON_REASONS = [
  "Tài liệu không đúng nội dung môn học.",
  "Tài liệu trùng lặp với học liệu đã có.",
  "Nội dung không phù hợp với quy định học liệu.",
  "Tài liệu thiếu thông tin hoặc chưa đạt yêu cầu.",
  "File PDF không đúng nội dung được mô tả.",
];

// ======================================================
// [01] HELPERS
// ======================================================

function readList<T>(data: unknown): T[] {
  if (Array.isArray(data)) {
    return data as T[];
  }

  if (data && typeof data === "object") {
    const object = data as Record<string, unknown>;

    for (const key of [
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

  throw new Error(
    "API trả về danh sách không hợp lệ."
  );
}

function validId(id: number): boolean {
  return Number.isSafeInteger(id) && id > 0;
}

function dateText(value?: string | null): string {
  if (!value) return "—";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("vi-VN", {
        hour12: false,
      });
}

function statusText(item: DocumentItem): string {
  if (item.review_status === "REJECTED") {
    return "Đã từ chối";
  }

  if (item.review_status === "PENDING") {
    return "Chờ duyệt";
  }

  if (
    item.review_status === "APPROVED" &&
    item.status === "READY"
  ) {
    return "READY · Đã duyệt";
  }

  if (
    item.review_status === "APPROVED" &&
    item.status === "PENDING"
  ) {
    return "Đã duyệt · Chờ RAG";
  }

  return `${item.review_status} · ${item.status}`;
}

// ======================================================
// [02] COMPONENT
// ======================================================

export default function DocumentsPage({
  token,
  role,
  mode,
  embedded = false,
  onEmbeddedBusyChange,
}: Props) {
  const teacher = role === "TEACHER";
  const admin = role === "ADMIN";
  const canManage = teacher || admin;
  const review = mode === "review";
  const adminLibrary = admin && embedded && !review;
  const [tab, setTab] = useState<"library" | "review" | "trash">(review ? "review" : "library");
  const [showUpload, setShowUpload] = useState(false);
  const [trashed, setTrashed] = useState<DocumentItem[]>([]);
  const [trashError, setTrashError] = useState("");
  const [trashLoaded, setTrashLoaded] = useState(false);
  const [libraryBusy, setLibraryBusy] = useState(false);

  useEffect(() => {
    setTab(review ? "review" : "library");
  }, [review]);

  const fileInput = useRef<HTMLInputElement>(null);

  // ====================================================
  // [03] STATE UPLOAD VÀ MÔN HỌC
  // ====================================================

  const [subjects, setSubjects] =
    useState<Subject[]>([]);

  const [subjectError, setSubjectError] =
    useState("");

  const [subjectId, setSubjectId] =
    useState("");

  const [title, setTitle] =
    useState("");

  const [visibility, setVisibility] =
    useState<Visibility>(role === "TEACHER" ? "COURSE" : "PUBLIC");

  const [file, setFile] =
    useState<File | null>(null);

  const [uploading, setUploading] =
    useState(false);

  const [lastUpload, setLastUpload] =
    useState<UploadResult | null>(null);

  // ====================================================
  // [04] STATE DUYỆT TÀI LIỆU
  // ====================================================

  const [pending, setPending] =
    useState<DocumentItem[]>([]);

  const [approvedIds, setApprovedIds] =
    useState<number[]>([]);

  const [approvalVisibilities, setApprovalVisibilities] =
    useState<Record<number, Visibility>>({});

  const [processedIds, setProcessedIds] =
    useState<number[]>([]);

  // ====================================================
  // [05] STATE TỪ CHỐI
  // ====================================================

  const [rejectingId, setRejectingId] =
    useState<number | null>(null);

  const [rejectionReason, setRejectionReason] =
    useState("");

  const [isCustomReason, setIsCustomReason] =
    useState(false);

  const [rejectionError, setRejectionError] =
    useState("");

  // ====================================================
  // [06] RAG TỰ ĐỘNG SAU KHI DUYỆT
  // ====================================================

  // [07] STATE THƯ VIỆN TÀI LIỆU
  // ====================================================

  const [managed, setManaged] =
    useState<DocumentItem[]>([]);

  const [historySubject, setHistorySubject] =
    useState("");

  const [historyStatus, setHistoryStatus] =
    useState("ALL");

  const [historyQuery, setHistoryQuery] =
    useState("");

  // ====================================================
  // [08] STATE CHUNG
  // ====================================================

  const [loading, setLoading] =
    useState(false);

  const [listError, setListError] =
    useState("");

  const [busyId, setBusyId] =
    useState<number | null>(null);

  const [readerDocument, setReaderDocument] =
    useState<Pick<DocumentItem, "document_id" | "title"> | null>(null);

  const [notice, setNotice] =
    useState("");

  const [error, setError] =
    useState("");

  const [reloadKey, setReloadKey] =
    useState(0);

  const [processingId, setProcessingId] = useState<number | null>(null);
  const processInFlight = useRef(false);
  const busy = uploading || busyId !== null || libraryBusy || processingId !== null;
  useEffect(() => { onEmbeddedBusyChange?.(busy); }, [busy, onEmbeddedBusyChange]);

  const refresh = () => {
    setReloadKey((old) => old + 1);
  };

  // ADMIN quản lý tài liệu dùng chung; giữ lý do từ chối đến khi xóa có xác nhận.
  const deleteRejected = async (doc: DocumentItem) => {
    if (!admin || busy || doc.review_status !== "REJECTED") return;
    if (!(await confirmAction(`Xóa vĩnh viễn “${doc.title}”? File và lịch sử đóng góp không thể khôi phục.`, {
      title: "Xóa vĩnh viễn", confirmLabel: "Xóa vĩnh viễn", tone: "danger",
    }))) return;
    setLibraryBusy(true);
    setError(""); setNotice("");
    try {
      const result = await apiRequest<ApiResponse<{ cleanup_warning?: string | null }>>(`/documents/${doc.document_id}`, { token, method: "DELETE" });
      if (!result.success) throw new Error(result.message || "Không thể xóa tài liệu.");
      setNotice(result.message || "Đã xóa tài liệu.");
      if (result.data?.cleanup_warning) setError(result.data.cleanup_warning);
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể xóa tài liệu.");
    } finally { setLibraryBusy(false); }
  };

  const subjectNames = useMemo(
    () =>
      new Map(
        subjects.map((s) => [
          s.subject_id,
          s.subject_name,
        ])
      ),
    [subjects]
  );

  // ====================================================
  // [09] LOAD MÔN PHỤ TRÁCH
  // ====================================================

  useEffect(() => {
    if (!teacher) return;

    const controller = new AbortController();

    const load = async () => {
      setSubjectError("");

      try {
        const result =
          await apiRequest<ApiResponse>(
            "/subjects/mine",
            {
              method: "GET",
              token,
              signal: controller.signal,
            }
          );

        if (controller.signal.aborted) return;

        if (!result.success) {
          throw new Error(
            result.message ||
              "Không tải được môn học."
          );
        }

        setSubjects(
          readList<Subject>(result.data)
        );

        setSubjectId("");
      } catch (err) {
        if (!controller.signal.aborted) {
          setSubjectError(
            err instanceof Error
              ? err.message
              : "Lỗi tải môn học."
          );
        }
      }
    };

    void load();

    return () => controller.abort();
  }, [teacher, token]);

  // ====================================================
  // [10] LOAD DANH SÁCH TÀI LIỆU
  // ====================================================

  useEffect(() => {
    if (!canManage) return;

    const controller = new AbortController();

    const load = async () => {
      setLoading(true);
      setListError("");

      const endpoint = async (url: string) => {
        const result = await apiRequest<ApiResponse>(
          url,
          {
            method: "GET",
            token,
            signal: controller.signal,
          }
        );

        if (!result.success) {
          throw new Error(
            result.message ||
              `Không tải được ${url}`
          );
        }

        return readList<DocumentItem>(
          result.data
        );
      };

      try {
        const [waiting, library] = await Promise.all([
          endpoint("/documents/pending"),
          endpoint("/documents/managed"),
        ]);

        if (controller.signal.aborted) return;

        setPending(waiting);
        setManaged(library);
      } catch (err) {
        if (!controller.signal.aborted) {
          setListError(
            err instanceof Error
              ? err.message
              : "Lỗi tải danh sách tài liệu."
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
  }, [canManage, token, reloadKey]);

  // ====================================================
  // Tải thùng rác riêng để lỗi ở đây không chặn kiểm duyệt.
  useEffect(() => {
    if (!teacher && !adminLibrary) return;
    const controller = new AbortController();
    setTrashLoaded(false);
    setTrashError("");
    void apiRequest<ApiResponse>("/documents/trash", { token, signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!result.success) throw new Error(result.message || "Không tải được thùng rác.");
        setTrashed(readList<DocumentItem>(result.data));
        setTrashLoaded(true);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setTrashError(err instanceof Error ? err.message : "Không tải được thùng rác.");
      });
    return () => controller.abort();
  }, [teacher, adminLibrary, token, reloadKey]);

  // [11] ĐÃ BỎ DROPDOWN RAG CŨ
  // ====================================================

  // [12] LỌC THƯ VIỆN TÀI LIỆU
  // ====================================================

  // Các tài liệu cũ chưa có uploaded_role vẫn được giữ trong lịch sử.
  const reviewHistory = useMemo(() => teacher
    ? managed.filter(doc => doc.review_status !== "PENDING" && (!doc.uploaded_role || doc.uploaded_role === "STUDENT" || doc.review_status !== "APPROVED"))
    : admin && embedded && review ? managed.filter(doc => doc.review_status !== "PENDING" && (!doc.uploaded_role || doc.uploaded_role === "STUDENT" || doc.review_status === "REJECTED")) : managed, [managed, teacher, admin, embedded, review]);

  const history = useMemo(
    () =>
      reviewHistory.filter((doc) => {
        const term = historyQuery
          .trim()
          .toLocaleLowerCase("vi");

        const subjectOk =
          !historySubject ||
          String(doc.subject_id) ===
            historySubject;

        const nameOk =
          !term ||
          doc.title
            .toLocaleLowerCase("vi")
            .includes(term);

        const statusOk =
          historyStatus === "ALL" ||
          (historyStatus === "APPROVED" && doc.review_status === "APPROVED") ||
          (historyStatus === "REVIEW" &&
            doc.review_status === "PENDING") ||
          (historyStatus === "PROCESS" &&
            doc.review_status === "APPROVED" &&
            doc.status === "PENDING") ||
          (historyStatus === "READY" &&
            doc.review_status === "APPROVED" &&
            doc.status === "READY") ||
          (historyStatus === "REJECTED" &&
            doc.review_status === "REJECTED");

        return subjectOk && nameOk && statusOk;
      }),
    [
      reviewHistory,
      historyStatus,
      historySubject,
      historyQuery,
    ]
  );

  // ====================================================
  // [13] UPLOAD PDF
  // ====================================================

  const upload = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (!canManage || busy) return;

    setError("");
    setNotice("");

    if (
      !title.trim() ||
      title.trim().length > 255
    ) {
      setError(
        "Tên tài liệu phải từ 1 đến 255 ký tự."
      );
      return;
    }

    if (
      !file ||
      !/\.pdf$/i.test(file.name) ||
      file.size <= 0 ||
      file.size > MAX_PDF_SIZE
    ) {
      setError(
        "Chọn file PDF hợp lệ, tối đa 200 MB."
      );
      return;
    }

    if (
      teacher &&
      !validId(Number(subjectId))
    ) {
      setError(
        "Vui lòng chọn môn phụ trách."
      );
      return;
    }

    const body = new FormData();

    body.append("file", file);
    body.append("title", title.trim());

    // Frontend COURSE -> Backend PRIVATE.
    body.append(
      "visibility",
      role === "STUDENT"
        ? "PRIVATE"
        : visibility === "COURSE"
          ? "PRIVATE"
          : "PUBLIC"
    );

    if (teacher) {
      body.append("subject_id", subjectId);
    } else if (admin) {
      const category = new FormData(event.currentTarget).get("category_id");
      if (typeof category === "string" && category) body.append("category_id", category);
    }

    setUploading(true);

    try {
      const result =
        await apiRequest<
          ApiResponse<UploadResult>
        >("/documents/upload", {
          method: "POST",
          token,
          body,
        });

      if (
        !result.success ||
        !result.data ||
        !validId(
          result.data.document_id
        )
      ) {
        throw new Error(
          result.message ||
            "Không upload được tài liệu."
        );
      }

      setLastUpload(result.data);
      setTitle("");
      setFile(null);

      if (fileInput.current) {
        fileInput.current.value = "";
      }

      setNotice(
        `Đã upload ${result.data.title}. Đang xử lý RAG...`
      );
      if (result.data.review_status === "APPROVED") {
        setApprovedIds(old => [...new Set([...old, result.data!.document_id])]);
        await process(result.data.document_id, true);
      }
      refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Upload thất bại."
      );
    } finally {
      setUploading(false);
    }
  };

  // ====================================================
  // [14] DAY26 - AUTO RAG CLEAN
  // Duyệt thành công sẽ tự gọi /process.
  // Nếu RAG lỗi, trạng thái APPROVED vẫn giữ nguyên.
  // ====================================================

  const approve = async (
    id: number,
    selectedVisibility: Visibility = "COURSE"
  ) => {
    if (!validId(id) || busy) return;

    const wasReady = pending.find(doc => doc.document_id === id)?.status === "READY";
    setBusyId(id);
    setError("");
    setNotice("");

    try {
      const result = await apiRequest<ApiResponse>(
        `/documents/${id}/approve`,
        {
          method: "PATCH",
          token,
          body: JSON.stringify({
            visibility: selectedVisibility === "COURSE" ? "PRIVATE" : "PUBLIC",
          }),
        }
      );

      if (!result.success) {
        throw new Error(
          result.message || "Không duyệt được tài liệu."
        );
      }

      // Đã duyệt thành công trong MySQL.
      setApprovedIds((old) => [
        ...new Set([...old, id]),
      ]);

      // Xóa khỏi danh sách chờ duyệt.
      setPending((list) =>
        list.filter((doc) => doc.document_id !== id)
      );

      // Cập nhật trạng thái tạm trong Thư viện.
      setManaged((list) =>
        list.map((doc) =>
          doc.document_id === id
            ? {
                ...doc,
                review_status: "APPROVED",
                visibility: selectedVisibility === "COURSE" ? "PRIVATE" : "PUBLIC",
              }
            : doc
        )
      );

      setRejectingId(null);
      setRejectionReason("");
      setIsCustomReason(false);
      setRejectionError("");

      setNotice(
        `Đã duyệt #${id}, đang tự xử lý RAG...`
      );

      // Tự xử lý, không yêu cầu bấm nút thứ hai.
      if (wasReady) {
        setNotice(`Đã duyệt #${id}. Tài liệu đã sẵn sàng.`);
      } else {
        await process(id, true);
      }

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Duyệt thất bại."
      );
    } finally {
      setBusyId(null);
      refresh();
    }
  };

  // ====================================================
  // [15] TỪ CHỐI TÀI LIỆU
  // ====================================================

  const openRejectForm = (id: number) => {
    if (!validId(id) || busy) return;

    setRejectingId(id);
    setRejectionReason("");
    setIsCustomReason(false);
    setRejectionError("");
    setError("");
    setNotice("");
  };

  const closeRejectForm = () => {
    if (busy) return;

    setRejectingId(null);
    setRejectionReason("");
    setIsCustomReason(false);
    setRejectionError("");
  };

  const rejectDocument = async (
    id: number,
    reason: string
  ) => {
    if (
      !validId(id) ||
      busy ||
      rejectingId !== id
    ) {
      return;
    }

    const cleanReason = reason.trim();

    if (cleanReason.length < 5) {
      setRejectionError(
        "Lý do từ chối cần có ít nhất 5 ký tự."
      );
      return;
    }

    if (
      cleanReason.length > MAX_REASON_LENGTH
    ) {
      setRejectionError(
        `Lý do không được vượt quá ${MAX_REASON_LENGTH} ký tự.`
      );
      return;
    }

    setBusyId(id);
    setRejectionError("");
    setError("");
    setNotice("");

    try {
      const result =
        await apiRequest<ApiResponse>(
          `/documents/${id}/reject`,
          {
            method: "PATCH",
            token,
            body: JSON.stringify({
              rejection_reason: cleanReason,
            }),
          }
        );

      if (!result.success) {
        throw new Error(
          result.message ||
            "Không thể từ chối tài liệu."
        );
      }

      setRejectingId(null);
      setRejectionReason("");
      setIsCustomReason(false);
      setRejectionError("");

      setPending((current) =>
        current.filter(
          (doc) => doc.document_id !== id
        )
      );

      setManaged((current) =>
        current.map((doc) =>
          doc.document_id === id
            ? {
                ...doc,
                review_status: "REJECTED",
                rejection_reason: cleanReason,
              }
            : doc
        )
      );

      setNotice(
        `Đã từ chối tài liệu #${id}. ` +
          "Lý do được lưu trong Thư viện tài liệu."
      );

      refresh();
    } catch (err) {
      setRejectionError(
        err instanceof Error
          ? err.message
          : "Không thể từ chối tài liệu."
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectSubmit = (
    event: FormEvent<HTMLFormElement>,
    id: number
  ) => {
    event.preventDefault();

    void rejectDocument(
      id,
      rejectionReason
    );
  };

  // ====================================================
  // [16] XỬ LÝ RAG + DOCLING
  // ====================================================

  const process = async (id: number, fromApprove = false) => {
    if (!validId(id) || processInFlight.current || (busy && !fromApprove)) return;
    processInFlight.current = true;
    setProcessingId(id);
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest<ApiResponse<ProcessResult>>(
        `/documents/${id}/process`, { method: "POST", token }
      );
      if (!result.success || result.data?.status !== "READY") {
        throw new Error(result.message || "Xử lý AI chưa hoàn tất.");
      }
      setProcessedIds(old => [...new Set([...old, id])]);
      setManaged(list => list.map(doc => doc.document_id === id ? { ...doc, status: "READY" } : doc));
      setNotice(`Tài liệu #${id} đã sẵn sàng hỏi AI.` +
        (result.data.preview_status === "UNAVAILABLE" ? " Chưa tạo được bản xem nguồn; vẫn có thể hỏi AI." : ""));
    } catch (err) {
      setError(`Tài liệu #${id}: ${err instanceof Error ? err.message : "Không thể xử lý AI."}`);
    } finally {
      processInFlight.current = false;
      setProcessingId(null);
      setBusyId(null);
      // Kể cả khi request thất bại, đồng bộ trạng thái thật từ MySQL.
      refresh();
    }
  };

  // ====================================================
  // [17] MỞ PDF BẰNG JWT
  // ====================================================

  const openPdf = (doc: DocumentItem) => {
    if (!Number.isSafeInteger(doc.document_id) || doc.document_id <= 0 || readerDocument) return;
    setError("");
    setReaderDocument({ document_id: doc.document_id, title: doc.title });
  };

  // ====================================================
  // [18] KIỂM TRA QUYỀN
  // ====================================================

  if (!canManage) {
    return (
      <section className="kd-documents">
        <p className="kd-documents__error">
          Không có quyền quản lý tài liệu.
        </p>
      </section>
    );
  }

  // ====================================================
  // [19] GIAO DIỆN
  // ====================================================

  return (
    <section className="kd-documents">
      {/* HEADER */}

      <div className="kd-documents__header">
        <div>
          <div className="kd-documents__eyebrow">
            KDOCUMENT LMS · HỌC LIỆU
          </div>

          <h2>
            {teacher ? "Quản lý tài liệu" : review ? "Kiểm duyệt học liệu" : adminLibrary ? "Tài liệu quản lý" : "Tài liệu dùng chung"}
          </h2>

          <p>
            {teacher
              ? "Quản lý kho học liệu, đóng góp của sinh viên và tài liệu đã xóa."
              : "Upload, duyệt và tự xử lý RAG; xem kết quả tại Thư viện."}
          </p>
        </div>

        <div className="kd-teacher-docs__header-actions">
        {(teacher || adminLibrary) && <button type="button" className="kd-documents__primary" disabled={busy} onClick={() => { setTab("library"); setShowUpload(true); }}>
          <span className="material-symbols-outlined">upload_file</span> Tải tài liệu lên
        </button>}
        <button
          type="button"
          className="kd-documents__secondary"
          disabled={busy || loading}
          onClick={refresh}
        >
          <span className="material-symbols-outlined">
            refresh
          </span>
          Làm mới
        </button>
        </div>
      </div>

      {(teacher || adminLibrary) && <>
        <div className="kd-teacher-docs__summary">
          {[
            { icon: "folder_open", label: "Học liệu đã kiểm duyệt", value: loading || listError ? "—" : managed.filter(doc => ["APPROVED", "REJECTED"].includes(doc.review_status)).length },
            { icon: "pending_actions", label: "Chờ kiểm duyệt", value: loading || listError ? "—" : pending.length },
            { icon: "delete_outline", label: "Thùng rác", value: trashLoaded ? trashed.length : "—" },
          ].map(item => <div key={item.label} className="kd-teacher-docs__stat">
            <span className="material-symbols-outlined">{item.icon}</span>
            <strong>{item.value}</strong><small>{item.label}</small>
          </div>)}
        </div>
        <nav className="kd-teacher-docs__tabs" aria-label="Quản lý tài liệu">
          {([
            { id: "library", label: "Kho học liệu" },
            { id: "review", label: `Kiểm duyệt${loading || listError ? "" : ` (${pending.length})`}` },
            { id: "trash", label: `Thùng rác${trashLoaded ? ` (${trashed.length})` : ""}` },
          ] as const).filter(item => teacher || item.id !== "review").map(item => <button key={item.id} type="button" aria-pressed={tab === item.id} disabled={busy} onClick={() => setTab(item.id)}>{item.label}</button>)}
        </nav>
      </>}

      {/* THÔNG BÁO */}

      {processingId !== null && (
        <p className="kd-documents__notice" role="status" aria-live="polite">
          Đang xử lý AI cho tài liệu #{processingId}. Tài liệu lớn có thể cần nhiều thời gian; hệ thống đang kiểm tra nội dung, vector và nguồn PDF.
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

      {error && (
        <p
          className="kd-documents__error"
          role="alert"
        >
          {error}
        </p>
      )}

      {subjectError && (
        <p
          className="kd-documents__error"
          role="alert"
        >
          {subjectError}
        </p>
      )}

      {listError && (
        <p
          className="kd-documents__error"
          role="alert"
        >
          {listError}
        </p>
      )}

      {/* ============================================== */}
      {/* [20] UPLOAD PDF */}
      {/* ============================================== */}

      {((!teacher && !review && !adminLibrary) || ((teacher || adminLibrary) && tab === "library" && showUpload)) && (
        <div className="kd-documents__panel">
          {(teacher || adminLibrary) && <div className="kd-teacher-docs__form-close"><button type="button" className="kd-documents__secondary" disabled={busy} onClick={() => setShowUpload(false)}>Ẩn biểu mẫu</button></div>}
          <h3>
            <span className="material-symbols-outlined">
              upload_file
            </span>
            Tải tài liệu PDF
          </h3>

          <p className="kd-documents__hint">
            Tài liệu giảng viên và quản trị viên được tự động duyệt, sau đó xử lý RAG.
          </p>

          <form
            className="kd-documents__form"
            onSubmit={(event) =>
              void upload(event)
            }
          >
            <label className="kd-documents__field">
              <span>Tên tài liệu *</span>

              <input
                value={title}
                onChange={(event) =>
                  setTitle(event.target.value)
                }
                placeholder="Nhập tên tài liệu..."
                maxLength={255}
                required
                disabled={busy}
              />
            </label>

            {teacher && (
              <label className="kd-documents__field">
                <span>Môn phụ trách *</span>

                <select
                  value={subjectId}
                  onChange={(event) =>
                    setSubjectId(event.target.value)
                  }
                  required
                  disabled={busy}
                >
                  <option value="">
                    Chọn môn học...
                  </option>

                  {subjects.map((subject) => (
                    <option
                      value={subject.subject_id}
                      key={subject.subject_id}
                    >
                      {subject.subject_code}
                      {" · "}
                      {subject.subject_name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {admin && <label className="kd-documents__field"><span>Lĩnh vực thư viện</span><LibraryCategorySelect token={token} disabled={busy}/></label>}
            {teacher && (
              <label className="kd-documents__field">
                <span>Phạm vi chia sẻ *</span>
                <select
                  value={visibility}
                  onChange={(event) =>
                    setVisibility(event.target.value as Visibility)
                  }
                  disabled={busy}
                >
                  <option value="COURSE">Chỉ truy cập khi được chia sẻ vào lớp</option>
                  <option value="PUBLIC">Công khai toàn hệ thống</option>
                </select>
                <small className="kd-documents__hint">
                  Tài liệu chỉ xuất hiện với sinh viên khi được chia sẻ vào lớp; chọn công khai nếu muốn đưa vào thư viện chung.
                </small>
              </label>
            )}
            {role === "STUDENT" && (
              <p className="kd-documents__hint">
                Giảng viên phụ trách sẽ quyết định tài liệu được công khai toàn hệ thống hay chỉ chia sẻ trong lớp sau khi kiểm duyệt.
              </p>
            )}

            {/* FILE PICKER */}

            <div className="kd-documents__field kd-documents__field--full">
              <span>
                File PDF * (tối đa 200 MB để xử lý RAG)
              </span>

              <div className="kd-documents__file-picker">
                <input
                  ref={fileInput}
                  id="kd-documents-file"
                  className="kd-documents__file-input"
                  type="file"
                  accept=".pdf,application/pdf"
                  disabled={busy}
                  onChange={(event) =>
                    setFile(
                      event.target.files?.[0] ??
                        null
                    )
                  }
                />

                <label
                  htmlFor="kd-documents-file"
                  className="kd-documents__file-button"
                >
                  <span className="material-symbols-outlined">
                    upload_file
                  </span>
                  Chọn tệp PDF
                </label>

                <div className="kd-documents__file-meta">
                  <strong>
                    {file
                      ? file.name
                      : "Chưa chọn tệp nào"}
                  </strong>

                  <small>
                    {file
                      ? `${(
                          file.size / 1024
                        ).toFixed(1)} KB`
                      : "Chỉ nhận PDF tối đa 200 MB"}
                  </small>
                </div>
              </div>
            </div>

            <div className="kd-documents__actions">
              <button
                type="submit"
                className="kd-documents__primary"
                disabled={
                  busy ||
                  (teacher && !subjectId)
                }
              >
                <span className="material-symbols-outlined">
                  cloud_upload
                </span>

                {uploading
                  ? "Đang upload..."
                  : "Tải tài liệu lên"}
              </button>
            </div>
          </form>

          {/* TÀI LIỆU VỪA UPLOAD */}

          {lastUpload && (
            <div className="kd-documents__recent">
              <strong>
                Vừa upload: #
                {lastUpload.document_id}
                {" · "}
                {lastUpload.title}
              </strong>

              <span>
                Trạng thái:{" "}
                {processedIds.includes(
                  lastUpload.document_id
                )
                  ? "READY"
                  : lastUpload.status}
                {" · "}
                Duyệt:{" "}
                {approvedIds.includes(
                  lastUpload.document_id
                )
                  ? "APPROVED"
                  : lastUpload.review_status}
              </span>

              {lastUpload.review_status !== "APPROVED" && !approvedIds.includes(
                lastUpload.document_id
              ) &&
                !managed.some(
                  (doc) =>
                    doc.document_id ===
                      lastUpload.document_id &&
                    doc.review_status === "REJECTED"
                ) && (
                  <button
                    type="button"
                    className="kd-documents__secondary"
                    disabled={busy}
                    onClick={() =>
                      void approve(
                        lastUpload.document_id
                      )
                    }
                  >
                    Duyệt tài liệu này
                  </button>
                )}

              {processedIds.includes(
                lastUpload.document_id
              ) && (
                <strong>
                  READY · Đã xử lý xong
                </strong>
              )}
            </div>
          )}
        </div>
      )}

      {/* ============================================== */}
      {/* [21] DANH SÁCH CHỜ DUYỆT */}
      {/* ============================================== */}

      {(teacher || adminLibrary) && tab !== "review" && <CourseMaterialsPage
        key={tab}
        token={token}
        view={tab === "trash" ? "trash" : "active"}
        admin={adminLibrary}
        subjects={subjects}
        documents={managed}
        trashed={trashed}
        loading={tab === "trash" ? !trashLoaded && !trashError : loading}
        loadError={tab === "trash" ? trashError : listError}
        busy={busy}
        onBusyChange={setLibraryBusy}
        onRefresh={refresh}
        onProcess={(id) => void process(id)}
        processingId={processingId}
        onOpenPdf={openPdf}
      />}

      {(!teacher && !adminLibrary || tab === "review") && <>
      <div className="kd-documents__panel">
        <div className="kd-documents__panel-heading">
          <div>
            <h3>
              <span className="material-symbols-outlined">
                fact_check
              </span>
              Tài liệu đóng góp chờ duyệt
            </h3>

            <p className="kd-documents__hint">
              Kiểm tra tài liệu trước khi phê duyệt
              hoặc từ chối.
            </p>
          </div>

          <span className="kd-documents__count">
            {pending.length} tài liệu
          </span>
        </div>

        {loading && (
          <p className="kd-documents__hint">
            Đang tải...
          </p>
        )}

        {!loading &&
          !listError &&
          pending.length === 0 && (
            <p className="kd-documents__empty">
              Không có tài liệu chờ duyệt.
            </p>
          )}

        {!loading && !listError && (
          <div className="kd-documents__list">
            {pending.map((doc) => {
              const id = doc.document_id;

              const approved =
                approvedIds.includes(id);

              const isRejecting =
                rejectingId === id;
              const approvalVisibility =
                approvalVisibilities[id] ??
                (doc.subject_id == null
                  ? "PUBLIC"
                  : doc.uploaded_role === "STUDENT"
                    ? "COURSE"
                    : doc.visibility === "PUBLIC"
                      ? "PUBLIC"
                      : "COURSE");

              return (
                <article
                  className="kd-documents__item"
                  key={id}
                  style={{
                    alignItems: "flex-start",
                  }}
                >
                  <div className="kd-documents__item-icon">
                    <span className="material-symbols-outlined">
                      picture_as_pdf
                    </span>
                  </div>

                  <div
                    className="kd-documents__item-main"
                    style={{ gap: 10 }}
                  >
                    <strong>
                      {doc.title}
                    </strong>

                    <small>
                      #{id}
                      {" · "}
                      {doc.subject_id == null
                        ? "Dùng chung"
                        : subjectNames.get(
                            doc.subject_id
                          ) ||
                          `Môn #${doc.subject_id}`}
                    </small>

                    <span className="kd-documents__state">
                      {approved
                        ? "ĐÃ DUYỆT"
                        : "CHỜ DUYỆT"}
                    </span>

                    {doc.uploader_name && <small>Người gửi: {doc.uploader_name}</small>}
                    {doc.contribution_note && <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{doc.contribution_note}</p>}
                    {/* FORM TỪ CHỐI */}

                    {isRejecting && !approved && (
                      <form
                        onSubmit={(event) =>
                          handleRejectSubmit(
                            event,
                            id
                          )
                        }
                        style={{
                          display: "grid",
                          gap: 12,
                          padding: 16,
                          border:
                            "1px solid #efd0d3",
                          borderRadius: 12,
                          background: "#fffafa",
                          width: "100%",
                          boxSizing: "border-box",
                        }}
                      >
                        <div>
                          <strong
                            style={{
                              color: "#a52a3c",
                              display: "block",
                              marginBottom: 5,
                            }}
                          >
                            Từ chối tài liệu
                          </strong>

                          <small>
                            Vui lòng chọn lý do
                            từ chối tài liệu.
                          </small>
                        </div>

                        <label
                          style={{
                            display: "grid",
                            gap: 6,
                            fontSize: 13,
                            fontWeight: 600,
                          }}
                        >
                          Lý do từ chối *

                          <select
                            value={
                              isCustomReason
                                ? "OTHER"
                                : rejectionReason
                            }
                            required
                            disabled={busy}
                            onChange={(event) => {
                              const value =
                                event.target.value;

                              setIsCustomReason(
                                value === "OTHER"
                              );

                              setRejectionReason(
                                value === "OTHER"
                                  ? ""
                                  : value
                              );

                              setRejectionError("");
                            }}
                            style={{
                              width: "100%",
                              padding: 11,
                              border:
                                "1px solid #e2d6d8",
                              borderRadius: 9,
                              background: "#fff",
                              font: "inherit",
                            }}
                          >
                            <option value="">
                              Chọn lý do từ chối...
                            </option>

                            {COMMON_REASONS.map(
                              (reason) => (
                                <option
                                  key={reason}
                                  value={reason}
                                >
                                  {reason}
                                </option>
                              )
                            )}

                            <option value="OTHER">
                              Khác (vui lòng ghi rõ lý do)
                            </option>
                          </select>
                        </label>

                        {isCustomReason && (
                          <label
                            style={{
                              display: "grid",
                              gap: 6,
                              fontSize: 13,
                              fontWeight: 600,
                            }}
                          >
                            Vui lòng ghi rõ lý do *

                            <textarea
                              rows={3}
                              required
                              minLength={5}
                              maxLength={
                                MAX_REASON_LENGTH
                              }
                              value={rejectionReason}
                              disabled={busy}
                              placeholder="Nhập lý do từ chối cụ thể..."
                              onChange={(event) => {
                                setRejectionReason(
                                  event.target.value
                                );
                                setRejectionError("");
                              }}
                              style={{
                                width: "100%",
                                padding: 12,
                                border:
                                  "1px solid #e2d6d8",
                                borderRadius: 9,
                                background: "#fff",
                                boxSizing: "border-box",
                                font: "inherit",
                                fontSize: 13,
                                resize: "vertical",
                              }}
                            />
                          </label>
                        )}

                        {isCustomReason && (
                          <small
                            style={{
                              textAlign: "right",
                            }}
                          >
                            {rejectionReason.length}/
                            {MAX_REASON_LENGTH} ký tự
                          </small>
                        )}

                        {rejectionError && (
                          <p
                            className="kd-documents__error"
                            role="alert"
                          >
                            {rejectionError}
                          </p>
                        )}

                        <div
                          style={{
                            display: "flex",
                            justifyContent:
                              "flex-end",
                            gap: 10,
                            flexWrap: "wrap",
                          }}
                        >
                          <button
                            type="button"
                            className="kd-documents__secondary"
                            disabled={busy}
                            onClick={closeRejectForm}
                          >
                            Hủy
                          </button>

                          <button
                            type="submit"
                            disabled={
                              busy ||
                              rejectionReason.trim()
                                .length < 5
                            }
                            style={{
                              background: "#b9384a",
                              color: "#fff",
                              border: "none",
                              borderRadius: 10,
                              padding:
                                "10px 16px",
                              fontWeight: 700,
                              fontSize: 13,
                              cursor: "pointer",
                            }}
                          >
                            {busyId === id
                              ? "Đang từ chối..."
                              : "Xác nhận từ chối"}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>

                  {/* NÚT DUYỆT / TỪ CHỐI */}

                  <div className="kd-documents__item-actions">
                    {!approved && (
                      <>
                        <label className="kd-documents__field" style={{ minWidth: 220 }}>
                          <span>Phạm vi sau khi duyệt</span>
                          <select
                            value={approvalVisibility}
                            disabled={busy || isRejecting}
                            onChange={(event) => setApprovalVisibilities(old => ({
                              ...old,
                              [id]: event.target.value as Visibility,
                            }))}
                          >
                            <option value="PUBLIC">Công khai toàn hệ thống</option>
                            <option value="COURSE" disabled={doc.subject_id == null}>
                              Chỉ chia sẻ trong lớp
                            </option>
                          </select>
                        </label>

                        <button
                          type="button"
                          className="kd-documents__secondary"
                          disabled={busy || readerDocument !== null}
                          onClick={() =>
                            openPdf(doc)
                          }
                        >
                          Xem PDF
                        </button>

                        <button
                          type="button"
                          className="kd-documents__primary"
                          disabled={
                            busy || isRejecting
                          }
                          onClick={() =>
                            void approve(id, approvalVisibility)
                          }
                        >
                          Duyệt
                        </button>

                        <button
                          type="button"
                          disabled={
                            busy || isRejecting
                          }
                          onClick={() =>
                            openRejectForm(id)
                          }
                          style={{
                            border:
                              "1px solid #f0c5cc",
                            borderRadius: 10,
                            padding:
                              "10px 14px",
                            background: "#fff1f3",
                            color: "#b9384a",
                            fontWeight: 700,
                            fontSize: 13,
                            cursor: "pointer",
                          }}
                        >
                          Từ chối
                        </button>
                      </>
                    )}

                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* ============================================== */}
      {/* [22] THƯ VIỆN TÀI LIỆU VÀ LỊCH SỬ DUYỆT */}
      {/* ============================================== */}

      <div className="kd-documents__panel">
        <div className="kd-documents__panel-heading">
          <div>
            <h3>
              <span className="material-symbols-outlined">
                folder_open
              </span>
              {teacher ? "Lịch sử kiểm duyệt" : "Thư viện tài liệu & lịch sử duyệt"}
            </h3>

            <p className="kd-documents__hint">
              {teacher ? "Theo dõi đóng góp của sinh viên và lịch sử tài liệu cũ." : "Xem lại tài liệu đã duyệt, READY, đang chờ hoặc bị từ chối."}
            </p>
          </div>

          <span className="kd-documents__count">
            {reviewHistory.length} tài liệu
          </span>
        </div>

        {/* BỘ LỌC */}

        <div className="kd-documents__form">
          <label className="kd-documents__field">
            <span>Tìm theo tên</span>

            <input
              value={historyQuery}
              onChange={(event) =>
                setHistoryQuery(
                  event.target.value
                )
              }
              placeholder="Nhập tên tài liệu..."
            />
          </label>

          <label className="kd-documents__field">
            <span>Trạng thái</span>

            <select
              value={historyStatus}
              onChange={(event) =>
                setHistoryStatus(
                  event.target.value
                )
              }
            >
              <option value="ALL">
                Tất cả
              </option>

              {teacher ? (
                <option value="APPROVED">Đã duyệt</option>
              ) : <>
              <option value="REVIEW">
                Chờ duyệt
              </option>

              <option value="PROCESS">
                Đã duyệt · Chờ RAG
              </option>

              <option value="READY">
                Đã duyệt · READY
              </option>

              </>}

              <option value="REJECTED">
                Từ chối
              </option>
            </select>
          </label>

          {teacher && (
            <label className="kd-documents__field">
              <span>Môn học</span>

              <select
                value={historySubject}
                onChange={(event) =>
                  setHistorySubject(
                    event.target.value
                  )
                }
              >
                <option value="">
                  Tất cả môn phụ trách
                </option>

                {subjects.map((subject) => (
                  <option
                    key={subject.subject_id}
                    value={subject.subject_id}
                  >
                    {subject.subject_code}
                    {" · "}
                    {subject.subject_name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {loading && (
          <p className="kd-documents__hint">
            Đang tải thư viện...
          </p>
        )}

        {!loading &&
          !listError &&
          history.length === 0 && (
            <p className="kd-documents__empty">
              Không có tài liệu phù hợp.
            </p>
          )}

        {!loading && !listError && (
          <div className="kd-documents__list">
            {history.map((doc) => (
              <article
                className="kd-documents__item"
                key={doc.document_id}
              >
                <div className="kd-documents__item-icon">
                  <span className="material-symbols-outlined">
                    picture_as_pdf
                  </span>
                </div>

                <div className="kd-documents__item-main">
                  <strong>
                    {doc.title}
                  </strong>

                  <small>
                    {doc.subject_name ||
                      (doc.subject_id == null
                        ? "Dùng chung"
                        : `Môn #${doc.subject_id}`)}
                    {" · "}
                    {doc.visibility === "PUBLIC"
                      ? "Công khai toàn hệ thống"
                      : "Chỉ chia sẻ trong lớp"}
                  </small>

                  <span
                    className="kd-documents__state"
                    style={{
                      color:
                        doc.review_status === "REJECTED"
                          ? "#b9384a"
                          : doc.review_status === "APPROVED" &&
                              doc.status === "READY"
                            ? "#25834e"
                            : undefined,
                    }}
                  >
                    {teacher && doc.review_status === "APPROVED" ? "Đã duyệt" : statusText(doc)}
                  </span>

                  {teacher && doc.review_status === "APPROVED" && doc.status !== "READY" && (
                    <small>{doc.status === "FAILED" ? "Chưa thể hỏi AI · cần xử lý lại" : doc.status === "PROCESSING" ? "Đang chuẩn bị dữ liệu cho AI" : "Chưa sẵn sàng hỏi AI"}</small>
                  )}
                  <small>
                    Tải lên: {dateText(doc.created_at)}
                    {doc.reviewed_at
                      ? ` · Duyệt: ${dateText(doc.reviewed_at)}`
                      : ""}
                  </small>

                  {/* LÝ DO TỪ CHỐI */}

                  {doc.review_status === "REJECTED" &&
                    doc.rejection_reason && (
                      <div
                        style={{
                          padding: "10px 12px",
                          border: "1px solid #f0d4d9",
                          borderRadius: 9,
                          background: "#fff5f6",
                          color: "#a52a3c",
                          fontSize: 12,
                          lineHeight: 1.6,
                        }}
                      >
                        <strong>
                          Lý do từ chối:
                        </strong>{" "}
                        {doc.rejection_reason}
                      </div>
                    )}
                </div>

                {/* CHỈ XEM PDF VÀ XỬ LÝ RAG.
                    KHÔNG CHỈNH SỬA Ở ĐÂY. */}

                <div
                  className="kd-documents__item-actions"
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "stretch",
                    gap: 8,
                  }}
                >
                  <button
                    type="button"
                    className="kd-documents__secondary"
                    disabled={
                      readerDocument !== null
                    }
                    onClick={() =>
                      openPdf(doc)
                    }
                  >
                    Xem PDF
                  </button>

                  {admin && doc.review_status === "REJECTED" && (
                    <button type="button" className="kd-teacher-docs__delete" disabled={busy} onClick={() => void deleteRejected(doc)}>
                      <span className="material-symbols-outlined">delete_forever</span> Xóa vĩnh viễn
                    </button>
                  )}

                  {doc.review_status === "APPROVED" &&
                    ["PENDING", "FAILED", "PROCESSING"].includes(
                      doc.status
                    ) && (
                      <button
                        type="button"
                        className="kd-documents__primary"
                        disabled={busy}
                        onClick={() =>
                          void process(
                            doc.document_id
                          )
                        }
                      >
                        {busyId === doc.document_id
                          ? "Đang xử lý RAG..."
                          : "Thử xử lý RAG"}
                      </button>
                    )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      </>}

      {/* DAY26: Auto RAG, thử lại trong Thư viện. */}
      {readerDocument && createPortal(
        <PdfAnnotationReader
          key={readerDocument.document_id}
          token={token}
          documentId={readerDocument.document_id}
          title={readerDocument.title}
          onClose={() => setReaderDocument(null)}
        />,
        document.body
      )}
    </section>
  );
}
