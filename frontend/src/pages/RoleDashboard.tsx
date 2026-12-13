import { confirmAction } from "../components/confirmAction";

import {
  useEffect,
  useState,
  type FormEvent,
} from "react";

import { createPortal } from "react-dom";
import PdfAnnotationReader from "../components/PdfAnnotationReader";
import ClassAssignmentsPanel from "./ClassAssignmentsPanel";
import ClassPostsPanel from "./ClassPostsPanel";
import { StudentAssignmentsPanel } from "./ClassSubmissionPanels";
import type { AppPage } from "../components/layout/AppLayout";
import { apiUrl } from "../services/api";

import "./RoleDashboard.css";
import "./ClassroomHome.css";

type UserRole = "STUDENT" | "TEACHER" | "ADMIN";
type ClassTab = "materials" | "assignments" | "members";

interface DashboardUser {
  user_id: number;
  full_name: string;
  role: string;
}

interface RoleDashboardProps {
  classroomsOnly?: boolean;
  user: DashboardUser;
  onNavigate: (page: AppPage) => void;
  onOpenAssistant?: (documentId: number, classId: number) => void;
}

interface Subject {
  subject_id: number;
  subject_code: string;
  subject_name: string;
}

interface Classroom {
  class_id: number;
  subject_id: number;
  subject_code: string;
  subject_name: string;
  class_name: string;
  description: string | null;
  status: "ACTIVE" | "ARCHIVED";
  student_count: number;
  teacher_count: number;
  created_at: string;
}

interface Teacher {
  user_id: number;
  full_name: string;
  email?: string;
}

interface ClassDetail extends Classroom {
  teachers: Teacher[];
}

interface ClassInvite {
  class_id: number;
  invite_code: string;
  invite_enabled: boolean;
}

interface ClassMember {
  user_id: number;
  full_name: string;
  email: string;
  joined_at: string;
}

interface AvailableDocument {
  document_id: number;
  title: string;
  document_type: string;
  file_size: number | string;
  created_at: string;
  visibility?: "PUBLIC" | "PRIVATE";
}

interface LearningDocument extends AvailableDocument {
  class_id: number;
  topic: string;
  added_at: string;
  added_by_name: string;
}

function groupMaterials(documents: LearningDocument[]) {
  const groups = new Map<string, LearningDocument[]>();
  for (const doc of documents) {
    const topic = doc.topic || "Tài liệu học tập";
    const group = groups.get(topic) || [];
    group.push(doc);
    groups.set(topic, group);
  }
  return Array.from(groups.entries());
}

interface ApiResult<T> {
  success: boolean;
  message?: string;
  data?: T;
}

// ======================================================
// [01] API VÀ PHIÊN ĐĂNG NHẬP
// ======================================================

function getToken(): string {
  try {
    const raw = sessionStorage.getItem("kdocument_session");
    if (!raw) return "";

    const session: unknown = JSON.parse(raw);

    if (!session || typeof session !== "object") {
      return "";
    }

    const token = (session as { token?: unknown }).token;

    return typeof token === "string" ? token : "";
  } catch {
    return "";
  }
}

async function api<T>(
  token: string,
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  if (!token) {
    throw new Error(
      "Phiên đăng nhập không tồn tại. Vui lòng đăng nhập lại."
    );
  }

  const response = await fetch(apiUrl(endpoint), {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body
        ? { "Content-Type": "application/json" }
        : {}),
      ...options.headers,
    },
  });

  let result: ApiResult<T>;

  try {
    result = (await response.json()) as ApiResult<T>;
  } catch {
    throw new Error(
      `Máy chủ trả phản hồi không hợp lệ (HTTP ${response.status}).`
    );
  }

  if (
    !response.ok ||
    !result.success ||
    result.data === undefined
  ) {
    throw new Error(
      result.message ||
        `Yêu cầu thất bại (HTTP ${response.status}).`
    );
  }

  return result.data;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Đã xảy ra lỗi không xác định.";
}

function isUserRole(role: string): role is UserRole {
  return (
    role === "STUDENT" ||
    role === "TEACHER" ||
    role === "ADMIN"
  );
}

// ======================================================
// [02] MÀN HÌNH CHÍNH
// ======================================================

export default function RoleDashboard({
  classroomsOnly = false,
  user,
  onNavigate,
  onOpenAssistant,
}: RoleDashboardProps) {
  const role = isUserRole(user.role) ? user.role : null;
  const token = getToken();

  const selectionKey =
    `kdocument_class_selected_${user.user_id}`;

  const isManager =
    role === "ADMIN" || role === "TEACHER";

  // Danh sách lớp và môn học
  const [classes, setClasses] = useState<Classroom[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [assignedTeachers, setAssignedTeachers] =
    useState<Teacher[]>([]);

  // Lớp đang mở - khôi phục sau F5
  const [selectedClassId, setSelectedClassId] =
    useState<number | null>(() => {
      try {
        const raw = sessionStorage.getItem(selectionKey);
        const id = Number(raw);

        return raw &&
          Number.isSafeInteger(id) &&
          id > 0
          ? id
          : null;
      } catch {
        return null;
      }
    });

  // Chi tiết lớp
  const [classDetail, setClassDetail] =
    useState<ClassDetail | null>(null);

  const [invite, setInvite] =
    useState<ClassInvite | null>(null);

  const [members, setMembers] =
    useState<ClassMember[]>([]);

  const [documents, setDocuments] =
    useState<LearningDocument[]>([]);

  const [documentError, setDocumentError] = useState("");
  const [availableDocuments, setAvailableDocuments] =
    useState<AvailableDocument[]>([]);
  const [availableError, setAvailableError] = useState("");
  const [materialsLoading, setMaterialsLoading] = useState(false);
  const [materialsReload, setMaterialsReload] = useState(0);
  const [showAddMaterial, setShowAddMaterial] = useState(false);
  const [materialId, setMaterialId] = useState("");
  const [materialTopic, setMaterialTopic] =
    useState("Tài liệu học tập");
  const [activeTab, setActiveTab] =
    useState<ClassTab>("materials");

  // Trạng thái giao diện
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [readingDocument, setReadingDocument] =
    useState<Pick<LearningDocument, "document_id" | "title"> | null>(null);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Biểu mẫu tham gia và tạo lớp
  const [showCreate, setShowCreate] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [className, setClassName] = useState("");
  const [description, setDescription] = useState("");
  const [teacherIds, setTeacherIds] =
    useState<number[]>([]);

  // ====================================================
  // [03] TẢI DANH SÁCH LỚP
  // ====================================================

  const refreshClasses = async () => {
    const rows = await api<Classroom[]>(
      token,
      "/classes/mine"
    );

    setClasses(rows);
  };

  useEffect(() => {
    let alive = true;

    const load = async () => {
      setLoading(true);
      setError("");

      try {
        const [classRows, subjectRows] = await Promise.all([
          api<Classroom[]>(token, "/classes/mine"),

          role === "TEACHER"
            ? api<Subject[]>(token, "/subjects/mine")
            : role === "ADMIN"
              ? api<Subject[]>(token, "/subjects")
              : Promise.resolve([] as Subject[]),
        ]);

        if (!alive) return;

        setClasses(classRows);
        setSubjects(subjectRows);
      } catch (err) {
        if (alive) {
          setError(getErrorMessage(err));
        }
      } finally {
        if (alive) {
          setLoading(false);
        }
      }
    };

    if (role) {
      void load();
    } else {
      setLoading(false);
    }

    return () => {
      alive = false;
    };
  }, [token, role]);

  // ====================================================
  // [04] ADMIN - GIẢNG VIÊN ĐƯỢC PHÂN CÔNG MÔN
  // ====================================================

  useEffect(() => {
    let alive = true;

    setAssignedTeachers([]);
    setTeacherIds([]);

    if (role !== "ADMIN" || !subjectId) {
      return;
    }

    void api<Teacher[]>(
      token,
      `/subjects/${subjectId}/teachers`
    )
      .then((rows) => {
        if (alive) {
          setAssignedTeachers(rows);
        }
      })
      .catch((err) => {
        if (alive) {
          setError(getErrorMessage(err));
        }
      });

    return () => {
      alive = false;
    };
  }, [role, subjectId, token]);

  // ====================================================
  // [05] GHI NHỚ LỚP SAU KHI F5
  // ====================================================

  useEffect(() => {
    try {
      if (selectedClassId) {
        sessionStorage.setItem(
          selectionKey,
          String(selectedClassId)
        );
      } else {
        sessionStorage.removeItem(selectionKey);
      }
    } catch {
      // Không để lỗi storage chặn giao diện.
    }
  }, [selectedClassId, selectionKey]);

  // ====================================================
  // [06] TẢI CHI TIẾT LỚP
  // ====================================================

  useEffect(() => {
    if (!selectedClassId || !role) {
      setClassDetail(null);
      setInvite(null);
      setMembers([]);
      return;
    }

    let alive = true;

    setDetailLoading(true);
    setError("");
    setClassDetail(null);
    setInvite(null);
    setMembers([]);

    const load = async () => {
      try {
        const detail = await api<ClassDetail>(
          token,
          `/classes/${selectedClassId}`
        );

        if (!alive) return;

        setClassDetail(detail);

        const jobs: Promise<unknown>[] = [];

        // Thông tin quản lý chỉ dành cho ADMIN/TEACHER.
        if (isManager) {
          jobs.push(
            api<ClassInvite>(
              token,
              `/classes/${selectedClassId}/invite`
            )
              .then((data) => {
                if (alive) {
                  setInvite(data);
                }
              })
              .catch((err) => {
                if (alive) {
                  setError(getErrorMessage(err));
                }
              }),

            api<ClassMember[]>(
              token,
              `/classes/${selectedClassId}/students`
            )
              .then((data) => {
                if (alive) {
                  setMembers(data);
                }
              })
              .catch((err) => {
                if (alive) {
                  setError(getErrorMessage(err));
                }
              })
          );
        }

        await Promise.all(jobs);
      } catch (err) {
        if (alive) {
          setError(getErrorMessage(err));
        }
      } finally {
        if (alive) {
          setDetailLoading(false);
        }
      }
    };

    void load();

    return () => {
      alive = false;
    };
  }, [selectedClassId, role, token, isManager]);

  // ====================================================
  // [06A] HỌC LIỆU RIÊNG CỦA LỚP
  // ====================================================

  const materialClassId = classDetail?.class_id;
  const materialClassStatus = classDetail?.status;

  useEffect(() => {
    setShowAddMaterial(false);
    setMaterialId("");
    setMaterialTopic("Tài liệu học tập");
  }, [selectedClassId, token]);

  useEffect(() => {
    setDocuments([]);
    setAvailableDocuments([]);
    setDocumentError("");
    setAvailableError("");

    if (!selectedClassId || materialClassId !== selectedClassId || !role) {
      setMaterialsLoading(false);
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    setMaterialsLoading(true);
    const endpoint = `/classes/${selectedClassId}/materials`;

    const load = async () => {
      const jobs: Promise<unknown>[] = [
        api<LearningDocument[]>(token, endpoint, { signal })
          .then((rows) => {
            if (!signal.aborted) setDocuments(rows);
          })
          .catch((err) => {
            if (!signal.aborted) setDocumentError(getErrorMessage(err));
          }),
      ];

      if (isManager && materialClassStatus === "ACTIVE") {
        jobs.push(
          api<AvailableDocument[]>(token, `${endpoint}/available`, { signal })
            .then((rows) => {
              if (!signal.aborted) setAvailableDocuments(rows);
            })
            .catch((err) => {
              if (!signal.aborted) setAvailableError(getErrorMessage(err));
            })
        );
      }

      await Promise.all(jobs);
      if (!signal.aborted) setMaterialsLoading(false);
    };

    void load();
    return () => controller.abort();
  }, [selectedClassId, materialClassId, materialClassStatus, role, token, isManager, materialsReload]);

  // ====================================================
  // [07] ĐIỀU HƯỚNG LỚP
  // ====================================================

  const selectClass = (id: number) => {
    setNotice("");
    setError("");
    setActiveTab("materials");
    setSelectedClassId(id);
  };

  const backToClasses = () => {
    if (busy) return;
    setSelectedClassId(null);
    setError("");
    setNotice("");
  };

  // ====================================================
  // [08] TEACHER / ADMIN - TẠO LỚP
  // ====================================================

  const handleCreate = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (busy || !isManager) return;

    setError("");
    setNotice("");
    setBusy(true);

    try {
      if (!subjectId || !className.trim()) {
        throw new Error(
          "Vui lòng chọn môn và nhập tên lớp."
        );
      }

      if (
        role === "ADMIN" &&
        teacherIds.length === 0
      ) {
        throw new Error(
          "ADMIN phải chọn ít nhất một giảng viên phụ trách môn."
        );
      }

      const body = {
        subject_id: Number(subjectId),
        class_name: className.trim(),
        description: description.trim(),

        ...(role === "ADMIN"
          ? { teacher_ids: teacherIds }
          : {}),
      };

      const created = await api<{
        class_id: number;
        invite_code: string;
      }>(token, "/classes", {
        method: "POST",
        body: JSON.stringify(body),
      });

      await refreshClasses();

      setShowCreate(false);
      setClassName("");
      setDescription("");

      selectClass(created.class_id);

      setNotice(
        `Đã tạo lớp thành công. Mã mời: ${created.invite_code}`
      );
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // ====================================================
  // [09] STUDENT - THAM GIA LỚP
  // ====================================================

  const handleJoin = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (busy || role !== "STUDENT") return;

    setError("");
    setNotice("");
    setBusy(true);

    try {
      const code = joinCode.trim().toUpperCase();

      if (!/^[A-HJ-NP-Z2-9]{10}$/.test(code)) {
        throw new Error(
          "Mã mời gồm 10 ký tự, không có chữ I, O hoặc số 0, 1."
        );
      }

      const joined = await api<{
        class_id: number;
      }>(token, "/classes/join", {
        method: "POST",
        body: JSON.stringify({
          invite_code: code,
        }),
      });

      await refreshClasses();

      setJoinCode("");
      selectClass(joined.class_id);

      setNotice("Tham gia lớp học thành công.");
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // ====================================================
  // [10] QUẢN LÝ MÃ MỜI
  // ====================================================

  const handleCopyInvite = async () => {
    if (!invite?.invite_code) return;

    try {
      await navigator.clipboard.writeText(
        invite.invite_code
      );

      setNotice(
        "Đã sao chép mã mời. Có thể gửi mã cho sinh viên."
      );

      setError("");
    } catch {
      setError(
        "Không tự sao chép được. Hãy chọn mã trong ô bên cạnh và sao chép thủ công."
      );
    }
  };

  const handleInviteAction = async (
    action: "rotate" | "toggle"
  ) => {
    if (!selectedClassId || !invite || busy) {
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");

    try {
      if (action === "rotate") {
        const updated = await api<ClassInvite>(
          token,
          `/classes/${selectedClassId}/invite/regenerate`,
          {
            method: "POST",
          }
        );

        setInvite(updated);
        setNotice(
          "Mã mới đã được tạo, mã cũ hết hiệu lực."
        );
      } else {
        const updated = await api<{
          class_id: number;
          invite_enabled: boolean;
        }>(
          token,
          `/classes/${selectedClassId}/invite`,
          {
            method: "PATCH",
            body: JSON.stringify({
              enabled: !invite.invite_enabled,
            }),
          }
        );

        setInvite((old) =>
          old
            ? {
                ...old,
                invite_enabled:
                  updated.invite_enabled,
              }
            : old
        );

        setNotice(
          updated.invite_enabled
            ? "Đã bật mã mời."
            : "Đã tạm khóa mã mời."
        );
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // ====================================================
  // [11] LƯU TRỮ / KÍCH HOẠT LỚP
  // ====================================================

  const handleArchive = async () => {
    if (!classDetail || busy) return;

    const next =
      classDetail.status === "ACTIVE"
        ? "ARCHIVED"
        : "ACTIVE";

    if (
      next === "ARCHIVED" &&
      !(await confirmAction("Lưu trữ lớp? Sinh viên mới sẽ không thể tham gia cho tới khi kích hoạt lại.", { title: "Lưu trữ lớp học", confirmLabel: "Lưu trữ" }))
    ) {
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");

    try {
      await api<{
        class_id: number;
        status: string;
      }>(
        token,
        `/classes/${classDetail.class_id}/status`,
        {
          method: "PATCH",
          body: JSON.stringify({
            status: next,
          }),
        }
      );

      setClassDetail((old) =>
        old
          ? { ...old, status: next }
          : old
      );

      await refreshClasses();

      setNotice(
        next === "ARCHIVED"
          ? "Đã lưu trữ lớp."
          : "Đã kích hoạt lại lớp."
      );
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // ====================================================
  // [11A] THÊM / GỠ HỌC LIỆU
  // ====================================================

  const canEditMaterials = isManager &&
    classDetail?.class_id === selectedClassId &&
    classDetail?.status === "ACTIVE";

  const handleAddMaterial = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedClassId || !canEditMaterials || busy || materialsLoading) return;

    const documentId = Number(materialId);
    const topic = materialTopic.trim();
    if (!availableDocuments.some((doc) => doc.document_id === documentId) ||
        !topic || topic.length > 120) {
      setError("Vui lòng chọn tài liệu và nhập chủ đề hợp lệ.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api<{ class_id: number; document_id: number; topic: string }>(
        token, `/classes/${selectedClassId}/materials`, {
          method: "POST",
          body: JSON.stringify({ document_id: documentId, topic }),
        }
      );
      setMaterialId("");
      setShowAddMaterial(false);
      setNotice("Đã thêm tài liệu vào lớp.");
      setMaterialsReload((value) => value + 1);
    } catch (err) {
      setError(getErrorMessage(err));
      setMaterialsReload((value) => value + 1);
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveMaterial = async (doc: LearningDocument) => {
    if (!selectedClassId || !canEditMaterials || busy || materialsLoading) return;
    if (!(await confirmAction(`Gỡ “${doc.title}” khỏi lớp? PDF gốc và dữ liệu RAG vẫn được giữ nguyên.`, { title: "Gỡ học liệu", confirmLabel: "Gỡ khỏi lớp", tone: "danger" }))) return;

    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api<{ class_id: number; document_id: number }>(
        token, `/classes/${selectedClassId}/materials/${doc.document_id}`,
        { method: "DELETE" }
      );
      setNotice("Đã gỡ tài liệu khỏi lớp.");
      setMaterialsReload((value) => value + 1);
    } catch (err) {
      setError(getErrorMessage(err));
      setMaterialsReload((value) => value + 1);
    } finally {
      setBusy(false);
    }
  };

  // ====================================================
  // [12] ĐỌC PDF VÀ GHI CHÚ CÁ NHÂN
  // ====================================================

  const openPdf = (doc: Pick<LearningDocument, "document_id" | "title">) => {
    if (!token || readingDocument) return;
    setError("");
    setReadingDocument({
      document_id: doc.document_id,
      title: doc.title,
    });
  };

  // ====================================================
  // [13] KIỂM TRA VAI TRÒ
  // ====================================================

  if (!role) {
    return (
      <section className="kd-classroom">
        <h2>Vai trò chưa được hỗ trợ</h2>
      </section>
    );
  }

  // ====================================================
  // [14] GIAO DIỆN
  // ====================================================

  return (
    <div className="kd-dashboard kd-classroom">
      {/* Lời chào */}

      {!classroomsOnly && (
      <section className="kd-dashboard__hero">
        <span className="kd-dashboard__eyebrow">
          KDOCUMENT LEARNING MANAGEMENT SYSTEM
        </span>

        <h2>
          Xin chào, {user.full_name}!
        </h2>

        <p>
          {role === "STUDENT"
            ? "Những lớp học đang tham gia và nội dung học tập của bạn."
            : role === "TEACHER"
              ? "Quản lý lớp giảng dạy, học liệu và sinh viên."
              : "Quản lý lớp học, giảng viên và vận hành Kdocument."}
        </p>
      </section>
      )}

      {/* Thông báo */}

      {error && (
        <div
          className="kd-classroom__alert kd-classroom__alert--error"
          role="alert"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          className="kd-classroom__alert kd-classroom__alert--success"
          role="status"
        >
          {notice}
        </div>
      )}

      {selectedClassId ? (
        /* ============================================= */
        /* TRANG CHI TIẾT LỚP */
        /* ============================================= */

        <section className="kd-classroom__section">
          <button
            className="kd-classroom__back"
            type="button"
            onClick={backToClasses}
            disabled={busy}
          >
            <span className="material-symbols-outlined">
              arrow_back
            </span>
            Trở về danh sách lớp
          </button>

          {detailLoading && !classDetail ? (
            <p>Đang tải thông tin lớp...</p>
          ) : classDetail?.class_id === selectedClassId ? (
            <>
              <div className="kd-classroom__detail-header">
                <div>
                  <div className="kd-classroom__meta">
                    {classDetail.subject_code}
                    {" · "}
                    {classDetail.subject_name}
                  </div>

                  <h2>{classDetail.class_name}</h2>

                  <p>
                    {classDetail.description ||
                      "Chưa có mô tả cho lớp học."}
                  </p>

                  <span className="kd-classroom__status">
                    {classDetail.status === "ACTIVE"
                      ? "Đang mở"
                      : "Đã lưu trữ"}
                  </span>
                </div>

                {isManager && (
                  <button
                    type="button"
                    className="kd-classroom__button kd-classroom__button--quiet"
                    onClick={() => void handleArchive()}
                    disabled={busy}
                  >
                    {classDetail.status === "ACTIVE"
                      ? "Lưu trữ lớp"
                      : "Kích hoạt lại"}
                  </button>
                )}
              </div>

              {/* Mã mời chỉ dành cho người quản lý */}

              {isManager && invite && (
                <div className="kd-classroom__invite-panel">
                  <div>
                    <h3>Mã mời tham gia lớp</h3>
                    <p>
                      Chỉ người có mã hợp lệ mới tham gia
                      được lớp này.
                    </p>
                  </div>

                  <div className="kd-classroom__invite-actions">
                    <input
                      aria-label="Mã mời"
                      readOnly
                      value={invite.invite_code}
                      onFocus={(event) =>
                        event.currentTarget.select()
                      }
                    />

                    <button
                      type="button"
                      className="kd-classroom__button"
                      onClick={() =>
                        void handleCopyInvite()
                      }
                    >
                      Sao chép
                    </button>

                    <button
                      type="button"
                      className="kd-classroom__button kd-classroom__button--quiet"
                      onClick={() =>
                        void handleInviteAction("rotate")
                      }
                      disabled={
                        busy ||
                        classDetail.status !== "ACTIVE"
                      }
                    >
                      Đổi mã
                    </button>

                    <button
                      type="button"
                      className="kd-classroom__button kd-classroom__button--quiet"
                      onClick={() =>
                        void handleInviteAction("toggle")
                      }
                      disabled={
                        busy ||
                        (classDetail.status !== "ACTIVE" &&
                          !invite.invite_enabled)
                      }
                    >
                      {invite.invite_enabled
                        ? "Khóa mã"
                        : "Bật mã"}
                    </button>
                  </div>

                  <p className="kd-classroom__hint">
                    {invite.invite_enabled &&
                    classDetail.status === "ACTIVE"
                      ? "Mã đang cho phép tham gia."
                      : "Đang không nhận thành viên mới."}
                    {" "}
                    Đổi mã không xóa thành viên cũ.
                  </p>
                </div>
              )}

              {/* Các tab trong lớp */}

              <div
                className="kd-classroom__tabs"
                role="tablist"
                aria-label="Nội dung lớp học"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "materials"}
                  className={
                    activeTab === "materials" ? "active" : ""
                  }
                  onClick={() =>
                    setActiveTab("materials")
                  }
                >
                  Bài đăng &amp; Học liệu
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "assignments"}
                  className={
                    activeTab === "assignments" ? "active" : ""
                  }
                  onClick={() =>
                    setActiveTab("assignments")
                  }
                >
                  Bài tập & Ôn tập
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "members"}
                  className={
                    activeTab === "members" ? "active" : ""
                  }
                  onClick={() =>
                    setActiveTab("members")
                  }
                >
                  Thành viên
                </button>
              </div>

              {/* TAB TÀI LIỆU */}

              {activeTab === "materials" && (
                <div className="kd-classroom__panel">
                  <ClassPostsPanel
                    key={`${user.user_id}:${classDetail.class_id}`}
                    token={token}
                    classId={classDetail.class_id}
                    userId={user.user_id}
                    manager={isManager}
                    archived={classDetail.status === "ARCHIVED"}
                    onOpenPdf={openPdf}
                    onAsk={onOpenAssistant}
                    onLibrary={role === "TEACHER" ? () => onNavigate("documents") : undefined}
                  />
                  <details className="kd-feed-legacy">
                    <summary>Học liệu đã gắn trước đây ({documents.length})</summary>
                    <div>
                  <div className="kd-classroom__heading">
                    <div>
                      <h3>Học liệu của lớp ({documents.length})</h3>
                      <p className="kd-classroom__hint">
                        Tài liệu đã được gắn vào lớp, nhóm theo chủ đề.
                      </p>
                    </div>
                    <div className="kd-classroom__form-row">
                      <button type="button"
                        className="kd-classroom__button kd-classroom__button--quiet"
                        disabled={busy || materialsLoading}
                        onClick={() => setMaterialsReload((value) => value + 1)}>
                        Làm mới
                      </button>
                      {canEditMaterials && (
                        <button type="button"
                          className="kd-classroom__button"
                          disabled={busy || materialsLoading}
                          onClick={() => setShowAddMaterial((value) => !value)}>
                          <span className="material-symbols-outlined">add</span>
                          {showAddMaterial ? "Đóng biểu mẫu" : "Thêm học liệu"}
                        </button>
                      )}
                    </div>
                  </div>

                  {classDetail.status === "ARCHIVED" && (
                    <p className="kd-classroom__hint">
                      Lớp đã lưu trữ. Học liệu chỉ có thể xem, không thể thêm hoặc gỡ.
                    </p>
                  )}

                  {canEditMaterials && showAddMaterial && (
                    <form className="kd-classroom__create-form" onSubmit={(event) => void handleAddMaterial(event)}>
                      <h3>Thêm PDF có sẵn vào lớp</h3>
                      <p className="kd-classroom__hint">
                        Chọn học liệu đã duyệt, sẵn sàng của môn này. Tài liệu PRIVATE chỉ truy cập được sau khi được chia sẻ vào lớp.
                      </p>
                      {availableError && <p role="alert" className="kd-classroom__alert kd-classroom__alert--error">{availableError}</p>}
                      <label>
                        Tài liệu
                        <select value={materialId} onChange={(event) => setMaterialId(event.target.value)}
                          required disabled={busy || materialsLoading || !!availableError}>
                          <option value="">-- Chọn tài liệu --</option>
                          {availableDocuments.map((doc) => (
                            <option key={doc.document_id} value={doc.document_id}>{doc.title} · {doc.visibility === "PRIVATE" ? "Chỉ lớp" : "Công khai"}</option>
                          ))}
                        </select>
                      </label>
                      {!materialsLoading && !availableError && availableDocuments.length === 0 && (
                        <p className="kd-classroom__hint">Không còn tài liệu đủ điều kiện để thêm.</p>
                      )}
                      <label>
                        Chủ đề
                        <input value={materialTopic} onChange={(event) => setMaterialTopic(event.target.value)}
                          maxLength={120} required disabled={busy} placeholder="Ví dụ: Chương 1 - Tổng quan" />
                      </label>
                      <button type="submit" className="kd-classroom__button"
                        disabled={busy || materialsLoading || !!availableError || !materialId || !materialTopic.trim()}>
                        {busy ? "Đang xử lý..." : "Thêm vào lớp"}
                      </button>
                    </form>
                  )}

                  {materialsLoading ? (
                    <p className="kd-classroom__empty">Đang tải học liệu...</p>
                  ) : documentError ? (
                    <p className="kd-classroom__alert kd-classroom__alert--error" role="alert">{documentError}</p>
                  ) : documents.length ? (
                    groupMaterials(documents).map(([topic, rows]) => (
                      <section key={topic} className="kd-classroom__material-group">
                        <h3>{topic} ({rows.length})</h3>
                        <div className="kd-classroom__list">
                          {rows.map((doc) => (
                            <div className="kd-classroom__list-item" key={doc.document_id}>
                              <span className="material-symbols-outlined">picture_as_pdf</span>
                              <div className="kd-classroom__list-body">
                                <strong>{doc.title}</strong>
                                <small>PDF · {doc.added_by_name} · {doc.visibility === "PRIVATE" ? "Chỉ trong lớp được chia sẻ" : "Công khai toàn hệ thống"}</small>
                              </div>
                              <button type="button" className="kd-classroom__button kd-classroom__button--quiet"
                                disabled={!token || readingDocument !== null || busy} onClick={() => openPdf(doc)}>
                                Đọc PDF
                              </button>
                              {onOpenAssistant && (
                                <button type="button" className="kd-classroom__button kd-classroom__button--quiet"
                                  disabled={busy} onClick={() => onOpenAssistant(doc.document_id, classDetail.class_id)}>
                                  Hỏi AI
                                </button>
                              )}
                              {canEditMaterials && (
                                <button type="button" className="kd-classroom__button kd-classroom__button--quiet"
                                  disabled={busy} onClick={() => void handleRemoveMaterial(doc)}>
                                  Gỡ khỏi lớp
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </section>
                    ))
                  ) : (
                    <p className="kd-classroom__empty">Lớp chưa có học liệu được gắn.</p>
                  )}

                  {role === "TEACHER" && (
                    <button type="button" className="kd-classroom__link" disabled={busy}
                      onClick={() => onNavigate("documents")}>
                      Quản lý kho tài liệu
                    </button>
                  )}
                    </div>
                  </details>
                </div>
              )}

              {/* TAB BÀI TẬP */}

              {activeTab === "assignments" && (
                isManager ? (
                  <ClassAssignmentsPanel
                    key={`${user.user_id}:${classDetail.class_id}`}
                    token={token}
                    classId={classDetail.class_id}
                    archived={classDetail.status === "ARCHIVED"}
                  />
                ) : (
                  <StudentAssignmentsPanel
                    key={`${user.user_id}:${classDetail.class_id}`}
                    token={token}
                    classId={classDetail.class_id}
                    archived={classDetail.status === "ARCHIVED"}
                  />
                )
              )}

              {/* TAB THÀNH VIÊN */}

              {activeTab === "members" && (
                <div className="kd-classroom__panel">
                  <h3>Giảng viên phụ trách</h3>

                  <div className="kd-classroom__list">
                    {classDetail.teachers.map((teacher) => (
                      <div
                        className="kd-classroom__list-item"
                        key={teacher.user_id}
                      >
                        <span className="material-symbols-outlined">
                          person
                        </span>

                        <strong>{teacher.full_name}</strong>
                      </div>
                    ))}
                  </div>

                  {isManager && (
                    <>
                      <h3>
                        Danh sách sinh viên ({members.length})
                      </h3>

                      {members.length ? (
                        <div className="kd-classroom__list">
                          {members.map((student) => (
                            <div
                              className="kd-classroom__list-item"
                              key={student.user_id}
                            >
                              <span className="material-symbols-outlined">
                                school
                              </span>

                              <div className="kd-classroom__list-body">
                                <strong>
                                  {student.full_name}
                                </strong>

                                <small>
                                  {student.email}
                                </small>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="kd-classroom__empty">
                          Chưa có sinh viên tham gia.
                        </p>
                      )}
                    </>
                  )}

                  {role === "STUDENT" && (
                    <p className="kd-classroom__hint">
                      Danh sách sinh viên chỉ hiển thị
                      với người quản lý lớp.
                    </p>
                  )}
                </div>
              )}
            </>
          ) : (
            <p className="kd-classroom__empty">
              Không tải được lớp học. Kiểm tra thông báo
              lỗi phía trên.
            </p>
          )}
        </section>
      ) : (
        /* ============================================= */
        /* DANH SÁCH LỚP TRÊN MÀN HÌNH CHÍNH */
        /* ============================================= */

        <>
          {/* Công cụ quản trị */}

          {role === "ADMIN" && !classroomsOnly && (
            <section
              className="kd-classroom__admin-links"
              aria-label="Điều hướng quản trị"
            >
              <button
                type="button"
                onClick={() =>
                  onNavigate("admin-users")
                }
              >
                <span className="material-symbols-outlined">
                  group
                </span>
                Quản lý người dùng
              </button>

              <button
                type="button"
                onClick={() =>
                  onNavigate("subjects")
                }
              >
                <span className="material-symbols-outlined">
                  school
                </span>
                Quản lý môn học
              </button>

              <button
                type="button"
                onClick={() =>
                  onNavigate("teacher-requests")
                }
              >
                <span className="material-symbols-outlined">
                  verified_user
                </span>
                Xét duyệt giảng viên
              </button>
            </section>
          )}

          <section className="kd-classroom__section">
            <div className="kd-classroom__heading">
              <div>
                <h2>
                  {role === "STUDENT"
                    ? "Lớp học của tôi"
                    : role === "TEACHER"
                      ? "Lớp học đang quản lý"
                      : "Quản lý lớp học"}
                </h2>

                <p>
                  {role === "STUDENT"
                    ? "Nhập mã do giảng viên cung cấp để tham gia."
                    : role === "TEACHER"
                      ? "Tạo và quản lý lớp thuộc môn được phân công."
                      : "Tạo lớp cho môn học và chỉ định giảng viên phụ trách."}
                </p>
              </div>

              {isManager && (
                <button
                  type="button"
                  className="kd-classroom__button"
                  onClick={() => {
                    setShowCreate((value) => !value);
                    setError("");
                  }}
                >
                  <span className="material-symbols-outlined">
                    add
                  </span>

                  {showCreate
                    ? "Đóng biểu mẫu"
                    : "Tạo lớp học"}
                </button>
              )}
            </div>

            {/* STUDENT nhập mã */}

            {role === "STUDENT" && (
              <form
                className="kd-classroom__join-form"
                onSubmit={(event) =>
                  void handleJoin(event)
                }
              >
                <label htmlFor="kd-join-code">
                  Tham gia lớp bằng mã mời
                </label>

                <div className="kd-classroom__form-row">
                  <input
                    id="kd-join-code"
                    value={joinCode}
                    onChange={(event) =>
                      setJoinCode(
                        event.target.value
                          .toUpperCase()
                          .replace(/\s/g, "")
                      )
                    }
                    maxLength={10}
                    placeholder="Nhập mã gồm 10 ký tự"
                    autoComplete="off"
                    required
                  />

                  <button
                    type="submit"
                    className="kd-classroom__button"
                    disabled={busy}
                  >
                    {busy
                      ? "Đang xử lý..."
                      : "Tham gia lớp"}
                  </button>
                </div>
              </form>
            )}

            {/* ADMIN / TEACHER tạo lớp */}

            {isManager && showCreate && (
              <form
                className="kd-classroom__create-form"
                onSubmit={(event) =>
                  void handleCreate(event)
                }
              >
                <h3>Tạo lớp học mới</h3>

                <div className="kd-classroom__fields">
                  <label>
                    Chọn môn học

                    <select
                      value={subjectId}
                      onChange={(event) =>
                        setSubjectId(event.target.value)
                      }
                      required
                    >
                      <option value="">
                        -- Chọn môn học --
                      </option>

                      {subjects.map((subject) => (
                        <option
                          key={subject.subject_id}
                          value={subject.subject_id}
                        >
                          {subject.subject_code}
                          {" - "}
                          {subject.subject_name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Tên lớp học

                    <input
                      value={className}
                      onChange={(event) =>
                        setClassName(event.target.value)
                      }
                      maxLength={150}
                      required
                      placeholder="Ví dụ: Lập trình Web nâng cao - Nhóm 01"
                    />
                  </label>
                </div>

                <label>
                  Mô tả lớp (không bắt buộc)

                  <textarea
                    value={description}
                    onChange={(event) =>
                      setDescription(event.target.value)
                    }
                    maxLength={2000}
                    rows={3}
                    placeholder="Thông tin học kỳ, lịch học, giới thiệu lớp..."
                  />
                </label>

                {/* ADMIN chọn giảng viên */}

                {role === "ADMIN" && (
                  <fieldset className="kd-classroom__teachers">
                    <legend>
                      Chọn giảng viên phụ trách môn
                    </legend>

                    {!subjectId ? (
                      <p>
                        Chọn môn học trước để xem giảng viên.
                      </p>
                    ) : assignedTeachers.length ? (
                      assignedTeachers.map((teacher) => (
                        <label key={teacher.user_id}>
                          <input
                            type="checkbox"
                            checked={teacherIds.includes(
                              teacher.user_id
                            )}
                            onChange={(event) =>
                              setTeacherIds((prev) =>
                                event.target.checked
                                  ? [
                                      ...prev,
                                      teacher.user_id,
                                    ]
                                  : prev.filter(
                                      (id) =>
                                        id !==
                                        teacher.user_id
                                    )
                              )
                            }
                          />

                          <span>
                            {teacher.full_name}
                            {teacher.email
                              ? ` (${teacher.email})`
                              : ""}
                          </span>
                        </label>
                      ))
                    ) : (
                      <p>
                        Môn này chưa có giảng viên được
                        phân công. Hãy phân công trong
                        mục Môn học trước.
                      </p>
                    )}
                  </fieldset>
                )}

                {role === "TEACHER" && (
                  <p className="kd-classroom__hint">
                    Bạn sẽ tự động là giảng viên quản lý
                    lớp vừa tạo.
                  </p>
                )}

                <button
                  type="submit"
                  className="kd-classroom__button"
                  disabled={
                    busy ||
                    subjects.length === 0
                  }
                >
                  {busy
                    ? "Đang tạo lớp..."
                    : "Tạo lớp và sinh mã mời"}
                </button>
              </form>
            )}

            {/* Thẻ lớp học */}

            {loading ? (
              <p className="kd-classroom__empty">
                Đang tải lớp học...
              </p>
            ) : classes.length ? (
              <div className="kd-classroom__grid">
                {classes.map((item, index) => (
                  <button
                    className="kd-classroom__card"
                    key={item.class_id}
                    type="button"
                    onClick={() =>
                      selectClass(item.class_id)
                    }
                  >
                    <div
                      className={
                        "kd-classroom__card-banner " +
                        `kd-classroom__card-banner--${index % 4}`
                      }
                    >
                      <span>
                        {item.subject_code}
                      </span>

                      <strong>
                        {item.class_name}
                      </strong>
                    </div>

                    <div className="kd-classroom__card-content">
                      <p>
                        {item.subject_name}
                      </p>

                      <div className="kd-classroom__card-footer">
                        <span>
                          {Number(item.student_count) || 0}
                          {" "}sinh viên
                        </span>

                        <span>
                          {item.status === "ACTIVE"
                            ? "Đang mở"
                            : "Đã lưu trữ"}
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="kd-classroom__empty">
                {role === "STUDENT"
                  ? "Bạn chưa tham gia lớp nào. Hãy nhập mã mời từ giảng viên."
                  : "Chưa có lớp học nào. Hãy tạo lớp đầu tiên để bắt đầu."}
              </div>
            )}
          </section>
        </>
      )}
      {readingDocument && createPortal(
        <PdfAnnotationReader
          key={`${user.user_id}:${readingDocument.document_id}`}
          token={token}
          documentId={readingDocument.document_id}
          title={readingDocument.title}
          onClose={() => setReadingDocument(null)}
        />,
        document.body
      )}
    </div>
  );
}
