
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import { confirmAction } from "./confirmAction";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { apiRequest } from "../services/api";
import SourcePreview from "./SourcePreview";

import "./RagChat.css";

// ======================================================
// KDOCUMENT - DAY21
// RAG CHAT + DOCUMENT SELECTOR
//
// - STUDENT/TEACHER chọn thư viện công khai hoặc lớp mình tham gia/phụ trách
// - Chọn môn và tài liệu trong đúng phạm vi đã chọn
// - ADMIN giữ bộ chọn và phạm vi AI toàn hệ thống hiện tại
// - Giữ lịch sử chat và citations; backend xác thực context ở từng lượt hỏi
// ======================================================

interface LibraryCitation {
  source_type?: "library";
  source_number: number;
  document_id: number;
  chunk_id: number;
  page_number: number | null;
  score?: number;
  class_id?: number | null;
  access_scope?: "PUBLIC" | "CLASS";
}

interface AttachmentCitation {
  source_type: "attachment";
  source_number: number;
  file_name: string;
  page_number: number;
  excerpt: string;
}
type Citation = LibraryCitation | AttachmentCitation;

interface RagResponse {
  success: boolean;
  message?: string;
  data?: {
    session_id: number;
    document_id: number;
    class_id?: number | null;
    answer: string;
    model: string | null;
    citations: Citation[];
  };
}

interface ChatSession {
  session_id: number;
  subject_id: number | null;
  class_id?: number | null;
  title: string;
  created_at: string;
  updated_at: string;
}

interface HistoryMessage {
  message_id: number;
  sender_type: "USER" | "ASSISTANT";
  content: string;
  document_id: number | null;
  model: string | null;
  citations: Citation[];
  restricted: boolean;
  created_at: string;
}

interface SessionListResponse {
  success: boolean;
  message?: string;
  data?: ChatSession[];
}

interface SessionDetailsResponse {
  success: boolean;
  message?: string;
  data?: {
    session: ChatSession;
    messages: HistoryMessage[];
  };
}

interface ActionResponse {
  success: boolean;
  message?: string;
}

interface ChatTurn {
  id: number;
  documentId: number | null;
  question: string;
  answer?: string;
  model?: string | null;
  citations?: Citation[];
  error?: string;
  focusedSource?: LibraryCitation;
  attachmentName?: string;
}

interface RagChatProps {
  token: string;
  role: "STUDENT" | "TEACHER" | "ADMIN";
  initialDocumentId?: number | null;
  initialClassId?: number | null;
}

interface PublicDocument {
  document_id: number;
  subject_id: number | null;
  subject_code?: string | null;
  subject_name?: string | null;
  title: string;
  visibility?: "PUBLIC" | "PRIVATE";
}

interface PublicDocumentsResponse {
  success: boolean;
  message?: string;
  data?: PublicDocument[];
  context?: {
    type: "PUBLIC" | "CLASS";
    class_id: number | null;
    class_name?: string;
    subject_name?: string;
    subject_code?: string;
  };
}

interface ClassroomOption {
  class_id: number;
  subject_id: number;
  subject_code: string;
  subject_name: string;
  class_name: string;
  status: "ACTIVE" | "ARCHIVED";
}

interface ClassroomListResponse {
  success: boolean;
  message?: string;
  data?: ClassroomOption[];
}

// ======================================================
// [01] HELPERS
// ======================================================

const getSubjectKey = (
  doc: PublicDocument
): string =>
  doc.subject_id === null
    ? "shared"
    : String(doc.subject_id);

const documentSelectStyle = {
  boxSizing: "border-box" as const,
  width: "100%",
  minWidth: 0,
  padding: "11px 12px",
  border: "1px solid #ded8eb",
  borderRadius: 10,
  background: "#fff",
  color: "#2c2940",
  font: "inherit",
};

// Chuyển [NGUỒN 1] thành link đến đúng citation.
const linkifyCitations = (
  answer: string,
  citations: Citation[],
  turnId: number
): string => {
  const validSources = new Set(
    citations.map(
      (item) => item.source_number
    )
  );

  return answer.replace(
    /\[NGUỒN\s+(\d+)\](?!\()/gi,
    (original, value: string) => {
      const sourceNumber = Number(value);

      if (!validSources.has(sourceNumber)) {
        return original;
      }

      const anchorId =
        `kd-source-${turnId}-${sourceNumber}`;

      return `[NGUỒN ${sourceNumber}](#${anchorId})`;
    }
  );
};

// ======================================================
// [02] KHÔI PHỤC LỊCH SỬ MYSQL
// ======================================================

const restoreChatTurns = (
  messages: HistoryMessage[]
): ChatTurn[] => {
  const restored: ChatTurn[] = [];
  let nextId = 1;

  for (const message of messages) {
    if (message.sender_type === "USER") {
      restored.push({
        id: nextId++,
        documentId: message.document_id,
        question: message.content,
      });

      continue;
    }

    if (message.sender_type !== "ASSISTANT") {
      continue;
    }

    const lastTurn =
      restored[restored.length - 1];

    const citations =
      !message.restricted &&
      Array.isArray(message.citations)
        ? message.citations
        : [];

    if (
      lastTurn &&
      lastTurn.answer === undefined
    ) {
      lastTurn.answer = message.content;
      lastTurn.model = message.model;
      lastTurn.citations = citations;
      const attached = citations.find((citation): citation is AttachmentCitation => citation.source_type === "attachment");
      if (attached) lastTurn.attachmentName = attached.file_name;
    } else {
      restored.push({
        id: nextId++,
        documentId: message.document_id,
        question:
          "Câu hỏi không có trong lịch sử.",
        answer: message.content,
        model: message.model,
        citations,
      });
    }
  }

  return restored;
};

const findLatestDocumentId = (
  turns: ChatTurn[]
): number | null => {
  for (
    let i = turns.length - 1;
    i >= 0;
    i--
  ) {
    const id = turns[i].documentId;

    if (
      id !== null &&
      Number.isSafeInteger(id) &&
      id > 0
    ) {
      return id;
    }
  }

  return null;
};

// ======================================================
// [03] COMPONENT
// ======================================================

export default function RagChat({
  token,
  role,
  initialDocumentId = null,
  initialClassId = null,
}: RagChatProps) {
  // ====================================================
  // [03.1] CLASS / DOCUMENT SELECTOR
  // ====================================================

  const [classrooms, setClassrooms] = useState<ClassroomOption[]>([]);
  const [selectedClassId, setSelectedClassId] = useState("");
  const [isClassesLoading, setIsClassesLoading] = useState(role !== "ADMIN");
  const [classesError, setClassesError] = useState("");

  const [documentId, setDocumentId] =
    useState("");

  const [
    selectedSubjectKey,
    setSelectedSubjectKey,
  ] = useState("");

  const [
    publicDocuments,
    setPublicDocuments,
  ] = useState<PublicDocument[]>([]);

  const [
    isDocumentsLoading,
    setIsDocumentsLoading,
  ] = useState(true);

  const [
    documentsError,
    setDocumentsError,
  ] = useState("");

  const [
    documentsReloadKey,
    setDocumentsReloadKey,
  ] = useState(0);

  // ====================================================
  // [03.2] CHAT STATE
  // ====================================================

  const [question, setQuestion] =
    useState("");

  const [focusedSource, setFocusedSource] = useState<LibraryCitation | null>(null);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [retryFileRequired, setRetryFileRequired] = useState("");
  const attachmentInput = useRef<HTMLInputElement>(null);
  const [historyHidden, setHistoryHidden] = useState(false);
  const [historySearch, setHistorySearch] = useState("");
  const [showDocuments, setShowDocuments] = useState(false);
  const questionRef = useRef<HTMLTextAreaElement>(null);

  const [turns, setTurns] =
    useState<ChatTurn[]>([]);

  const [isSending, setIsSending] =
    useState(false);

  const [formError, setFormError] =
    useState("");

  const [copiedId, setCopiedId] =
    useState<number | null>(null);

  // ====================================================
  // [03.3] SESSION STATE
  // ====================================================

  const [sessions, setSessions] =
    useState<ChatSession[]>([]);

  const [
    activeSessionId,
    setActiveSessionId,
  ] = useState<number | null>(null);

  const [
    isHistoryLoading,
    setIsHistoryLoading,
  ] = useState(true);

  const [
    isSessionLoading,
    setIsSessionLoading,
  ] = useState(false);

  const [historyError, setHistoryError] =
    useState("");

  const [
    editingSessionId,
    setEditingSessionId,
  ] = useState<number | null>(null);

  const [
    editingTitle,
    setEditingTitle,
  ] = useState("");

  const [
    sessionActionId,
    setSessionActionId,
  ] = useState<number | null>(null);

  // ====================================================
  // [04] REFS
  // ====================================================

  const messagesRef =
    useRef<HTMLDivElement>(null);

  const nextTurnId = useRef(1);

  const requestInProgress =
    useRef(false);

  const sessionRequestRef =
    useRef<AbortController | null>(
      null
    );

  const generationRef = useRef(0);

  const pendingTurnId = isSending
    ? turns[turns.length - 1]?.id
    : undefined;

  const isNavigationDisabled =
    isSending ||
    isHistoryLoading ||
    isSessionLoading ||
    sessionActionId !== null;

  // STUDENT/TEACHER chỉ được chọn lớp mình tham gia/phụ trách.
  useEffect(() => {
    if (role === "ADMIN") {
      setIsClassesLoading(false);
      return;
    }
    const controller = new AbortController();
    setIsClassesLoading(true);
    setClassesError("");
    void apiRequest<ClassroomListResponse>("/classes/mine", {
      method: "GET", token, signal: controller.signal,
    }).then(response => {
      if (controller.signal.aborted) return;
      if (!response.success || !Array.isArray(response.data)) {
        throw new Error(response.message || "Không tải được danh sách lớp học.");
      }
      setClassrooms(response.data.filter(item => Number.isSafeInteger(Number(item.class_id)) && Number(item.class_id) > 0));
    }).catch(error => {
      if (!controller.signal.aborted) {
        setClassrooms([]);
        setClassesError(error instanceof Error ? error.message : "Không tải được danh sách lớp học.");
      }
    }).finally(() => {
      if (!controller.signal.aborted) setIsClassesLoading(false);
    });
    return () => controller.abort();
  }, [role, token]);

  useEffect(() => {
    if (role === "ADMIN") return;
    if (Number.isSafeInteger(initialClassId) && Number(initialClassId) > 0) {
      setSelectedClassId(String(initialClassId));
    }
  }, [initialClassId, role]);

  // DAY23_AI_HANDOFF
  useEffect(() => {
    if (
      !Number.isSafeInteger(initialDocumentId) ||
      initialDocumentId === null ||
      initialDocumentId <= 0 ||
      isHistoryLoading
    ) {
      return;
    }

    // Mở một cuộc hội thoại mới.
    setFocusedSource(null);
    setAttachment(null);
    setRetryFileRequired("");
    setActiveSessionId(null);
    setTurns([]);
    setQuestion("");
    setFormError("");

    // Khôi phục đúng lớp trước, sau đó tải danh sách học liệu theo lớp.
    if (role !== "ADMIN" && initialClassId !== null && initialClassId > 0) {
      setSelectedClassId(String(initialClassId));
    }
    // Chọn đúng tài liệu từ lớp hoặc thư viện công khai.
    setDocumentId(String(initialDocumentId));

    nextTurnId.current = 1;
  }, [initialDocumentId, initialClassId, isHistoryLoading, role]);

  // ====================================================
  // [05] NHÓM TÀI LIỆU THEO MÔN
  // ====================================================

  const subjectMap =
    new Map<string, string>();

  for (const doc of publicDocuments) {
    const key = getSubjectKey(doc);

    if (!subjectMap.has(key)) {
      const name =
        doc.subject_id === null
          ? "Tài liệu dùng chung"
          : [
              doc.subject_code,
              doc.subject_name,
            ]
              .filter(Boolean)
              .join(" · ") ||
            `Môn học #${doc.subject_id}`;

      subjectMap.set(key, name);
    }
  }

  const subjectOptions =
    Array.from(
      subjectMap.entries()
    ).sort((a, b) =>
      a[1].localeCompare(b[1], "vi")
    );

  const documentsInSubject =
    publicDocuments.filter(
      (doc) =>
        getSubjectKey(doc) ===
        selectedSubjectKey
    );

  const selectedDocument =
    publicDocuments.find(
      (doc) =>
        String(doc.document_id) ===
        documentId
    );

  // ====================================================
  // [06] TỰ CHỌN MÔN KHI KHÔI PHỤC CHAT
  // ====================================================

  useEffect(() => {
    if (!documentId) return;

    const found =
      publicDocuments.find(
        (doc) =>
          String(doc.document_id) ===
          documentId
      );

    if (found) {
      setSelectedSubjectKey(
        getSubjectKey(found)
      );
    }
  }, [documentId, publicDocuments]);

  // ====================================================
  // [07] TẢI DANH SÁCH TÀI LIỆU CÔNG KHAI
  // ====================================================

  useEffect(() => {
    const controller =
      new AbortController();

    const loadDocuments = async () => {
      setIsDocumentsLoading(true);
      setDocumentsError("");

      try {
        const endpoint = role === "ADMIN"
          ? "/documents/accessible"
          : `/rag/documents${selectedClassId ? `?class_id=${encodeURIComponent(selectedClassId)}` : ""}`;
        const response =
          await apiRequest<PublicDocumentsResponse>(endpoint, {
            method: "GET",
            token,
            signal: controller.signal,
          });

        if (controller.signal.aborted) {
          return;
        }

        if (
          !response.success ||
          !Array.isArray(response.data)
        ) {
          throw new Error(
            response.message ||
              "Không tải được danh sách tài liệu."
          );
        }

        const rows =
          response.data.filter(
            (item) =>
              Number.isSafeInteger(
                Number(item.document_id)
              ) &&
              Number(item.document_id) > 0 &&
              typeof item.title === "string"
          );

        setPublicDocuments(rows);
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        setPublicDocuments([]);

        setDocumentsError(
          error instanceof Error
            ? error.message
            : "Không tải được danh sách tài liệu."
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsDocumentsLoading(false);
        }
      }
    };

    void loadDocuments();

    return () => controller.abort();
  }, [token, documentsReloadKey, role, selectedClassId]);

  // ====================================================
  // [07A] TÀI LIỆU ĐIỀU HƯỚNG RIÊNG CHO ADMIN
  // STUDENT/TEACHER dùng /rag/documents đã lọc theo lớp hoặc PUBLIC.
  // Không gọi fallback metadata cho họ để tránh trộn tài liệu lớp khác.
  // ====================================================

  useEffect(() => {
    if (role !== "ADMIN") return;
    const targetDocumentId = Number(documentId);
    if (
      !Number.isSafeInteger(targetDocumentId) ||
      targetDocumentId <= 0 ||
      publicDocuments.some(doc => Number(doc.document_id) === targetDocumentId)
    ) {
      return;
    }

    const controller = new AbortController();

    void apiRequest<{
      success: boolean;
      message?: string;
      data?: PublicDocument;
    }>(`/documents/${targetDocumentId}`, {
      method: "GET",
      token,
      signal: controller.signal,
    }).then(response => {
      if (controller.signal.aborted) return;
      if (!response.success || !response.data) {
        throw new Error(response.message || "Không có quyền mở tài liệu lớp học.");
      }

      setPublicDocuments(current =>
        current.some(doc => Number(doc.document_id) === targetDocumentId)
          ? current
          : [...current, response.data!]
      );
      setSelectedSubjectKey(getSubjectKey(response.data));
    }).catch(error => {
      if (!controller.signal.aborted) {
        setDocumentsError(
          error instanceof Error ? error.message : "Không thể mở tài liệu lớp học."
        );
      }
    });

    return () => controller.abort();
  }, [documentId, token, publicDocuments, role]);

  // Khi rời điểm mở AI từ lớp để quay về trợ lý chung,
  // bỏ tài liệu PRIVATE khỏi bộ chọn; thư viện chung chỉ là PUBLIC.
  useEffect(() => {
    if (role !== "ADMIN" || initialDocumentId !== null) return;

    const selectedPrivate = publicDocuments.some(
      doc => String(doc.document_id) === documentId && doc.visibility === "PRIVATE"
    );
    if (!selectedPrivate) return;

    setPublicDocuments(current => current.filter(doc => doc.visibility !== "PRIVATE"));
    setDocumentId("");
    setActiveSessionId(null);
    setTurns([]);
    setFocusedSource(null);
  }, [initialDocumentId, role, publicDocuments, documentId]);

  // ====================================================
  // [08] TỰ ĐỘNG CUỘN CHAT
  // ====================================================

  useEffect(() => {
    const element =
      messagesRef.current;

    if (!element) return;

    element.scrollTo({
      top: element.scrollHeight,
      behavior: "smooth",
    });
  }, [turns, isSending]);

  // ====================================================
  // [09] KHỞI TẠO LỊCH SỬ CHAT
  // ====================================================

  useEffect(() => {
    const controller =
      new AbortController();

    const generationTracker =
      generationRef;

    const generation =
      ++generationTracker.current;

    const initializeHistory =
      async () => {
        requestInProgress.current =
          false;

        setIsSending(false);
        setIsSessionLoading(false);
        setIsHistoryLoading(true);

        setHistoryError("");
        setSessions([]);
        setTurns([]);
        setFocusedSource(null);
        setAttachment(null);
        setRetryFileRequired("");
        setActiveSessionId(null);
        setQuestion("");
        if (initialClassId === null) setSelectedClassId("");

        setDocumentId("");
        setSelectedSubjectKey("");

        setCopiedId(null);
        setEditingSessionId(null);
        setEditingTitle("");

        nextTurnId.current = 1;

        sessionRequestRef.current?.abort();
        sessionRequestRef.current = null;

        try {
          const list =
            await apiRequest<
              SessionListResponse
            >("/chat/sessions", {
              method: "GET",
              token,
              signal: controller.signal,
            });

          if (
            controller.signal.aborted ||
            generation !==
              generationRef.current
          ) {
            return;
          }

          if (
            !list.success ||
            !Array.isArray(list.data)
          ) {
            throw new Error(
              list.message ||
                "Không thể tải lịch sử hội thoại."
            );
          }

          setSessions(list.data);

          if (
            list.data.length === 0 ||
            initialClassId !== null ||
            initialDocumentId !== null
          ) {
            return;
          }

          const latestId =
            list.data[0].session_id;

          const detail =
            await apiRequest<
              SessionDetailsResponse
            >(
              `/chat/sessions/${latestId}`,
              {
                method: "GET",
                token,
                signal: controller.signal,
              }
            );

          if (
            controller.signal.aborted ||
            generation !==
              generationRef.current
          ) {
            return;
          }

          if (
            !detail.success ||
            !detail.data
          ) {
            throw new Error(
              detail.message ||
                "Không thể tải phiên hội thoại."
            );
          }

          const restored =
            restoreChatTurns(
              detail.data.messages
            );

          nextTurnId.current =
            restored.length + 1;

          setTurns(restored);
          setActiveSessionId(latestId);
          setSelectedClassId(detail.data.session.class_id == null ? "" : String(detail.data.session.class_id));

          const latestDocumentId =
            findLatestDocumentId(
              restored
            );

          if (
            latestDocumentId !== null
          ) {
            setDocumentId(
              String(
                latestDocumentId
              )
            );
          }
        } catch (error) {
          if (
            controller.signal.aborted ||
            generation !==
              generationRef.current
          ) {
            return;
          }

          setHistoryError(
            error instanceof Error
              ? error.message
              : "Không thể tải lịch sử hội thoại."
          );
        } finally {
          if (
            !controller.signal.aborted &&
            generation ===
              generationRef.current
          ) {
            setIsHistoryLoading(false);
          }
        }
      };

    void initializeHistory();

    return () => {
      generationTracker.current++;
      controller.abort();
    };
  }, [token, initialClassId, initialDocumentId]);

  // ====================================================
  // [10] LÀM MỚI LỊCH SỬ CHAT
  // ====================================================

  const refreshSessions = async () => {
    const response =
      await apiRequest<
        SessionListResponse
      >("/chat/sessions", {
        method: "GET",
        token,
      });

    if (
      !response.success ||
      !Array.isArray(response.data)
    ) {
      throw new Error(
        response.message ||
          "Không thể cập nhật danh sách hội thoại."
      );
    }

    setSessions(response.data);
  };

  // ====================================================
  // [11] MỞ PHIÊN HỘI THOẠI
  // ====================================================

  const openSession = async (
    sessionId: number
  ) => {
    if (
      isNavigationDisabled ||
      activeSessionId === sessionId
    ) {
      return;
    }

    sessionRequestRef.current?.abort();

    const controller =
      new AbortController();

    sessionRequestRef.current =
      controller;

    const generation =
      generationRef.current;

    setIsSessionLoading(true);
    setHistoryError("");

    try {
      const response =
        await apiRequest<
          SessionDetailsResponse
        >(
          `/chat/sessions/${sessionId}`,
          {
            method: "GET",
            token,
            signal: controller.signal,
          }
        );

      if (
        controller.signal.aborted ||
        generation !==
          generationRef.current
      ) {
        return;
      }

      if (
        !response.success ||
        !response.data
      ) {
        throw new Error(
          response.message ||
            "Không thể mở cuộc hội thoại."
        );
      }

      const restored =
        restoreChatTurns(
          response.data.messages
        );

      nextTurnId.current =
        restored.length + 1;

      setTurns(restored);
      setAttachment(null);
      setRetryFileRequired("");
      setFocusedSource(null);
      setActiveSessionId(sessionId);
      setSelectedClassId(response.data.session.class_id == null ? "" : String(response.data.session.class_id));

      setQuestion("");
      setCopiedId(null);

      const latestDocumentId =
        findLatestDocumentId(
          restored
        );

      if (latestDocumentId !== null) {
        setDocumentId(
          String(latestDocumentId)
        );
      }
    } catch (error) {
      if (
        controller.signal.aborted ||
        generation !==
          generationRef.current
      ) {
        return;
      }

      setHistoryError(
        error instanceof Error
          ? error.message
          : "Không thể mở cuộc hội thoại."
      );
    } finally {
      if (
        sessionRequestRef.current ===
        controller
      ) {
        sessionRequestRef.current =
          null;

        setIsSessionLoading(false);
      }
    }
  };

  // ====================================================
  // [12] CHAT MỚI
  // ====================================================

  const startNewChat = () => {
    if (isNavigationDisabled) return;

    sessionRequestRef.current?.abort();
    sessionRequestRef.current = null;

    setFocusedSource(null);
    setAttachment(null);
    setRetryFileRequired("");
    setActiveSessionId(null);
    setTurns([]);
    setQuestion("");
    setFormError("");
    setHistoryError("");
    setCopiedId(null);

    setEditingSessionId(null);
    setEditingTitle("");

    nextTurnId.current = 1;
  };

  // ====================================================
  // [13] ĐỔI TÊN HỘI THOẠI
  // ====================================================

  const renameSession = async (
    sessionId: number
  ) => {
    if (isNavigationDisabled) return;

    const title =
      editingTitle.trim();

    if (
      !title ||
      title.length > 255
    ) {
      setHistoryError(
        "Tên hội thoại phải có từ 1 đến 255 ký tự."
      );
      return;
    }

    setSessionActionId(sessionId);
    setHistoryError("");

    try {
      const response =
        await apiRequest<
          ActionResponse
        >(
          `/chat/sessions/${sessionId}`,
          {
            method: "PATCH",
            token,
            body: JSON.stringify({
              title,
            }),
          }
        );

      if (!response.success) {
        throw new Error(
          response.message ||
            "Không thể đổi tên hội thoại."
        );
      }

      setSessions(
        (previous) =>
          previous.map(
            (session) =>
              session.session_id ===
              sessionId
                ? {
                    ...session,
                    title,
                  }
                : session
          )
      );

      setEditingSessionId(null);
      setEditingTitle("");
    } catch (error) {
      setHistoryError(
        error instanceof Error
          ? error.message
          : "Không thể đổi tên hội thoại."
      );
    } finally {
      setSessionActionId(null);
    }
  };

  // ====================================================
  // [14] XÓA PHIÊN
  // ====================================================

  const deleteSession = async (
    sessionId: number
  ) => {
    if (isNavigationDisabled) return;

    const confirmed =
      (await confirmAction(
        `Xóa hội thoại #${sessionId}?\n\n` +
          "Các tin nhắn trong phiên cũng sẽ bị xóa.",
        { title: "Xóa hội thoại", confirmLabel: "Xóa hội thoại", tone: "danger" }
      ));

    if (!confirmed) return;

    setSessionActionId(sessionId);
    setHistoryError("");

    try {
      const response =
        await apiRequest<
          ActionResponse
        >(
          `/chat/sessions/${sessionId}`,
          {
            method: "DELETE",
            token,
          }
        );

      if (!response.success) {
        throw new Error(
          response.message ||
            "Không thể xóa hội thoại."
        );
      }

      setSessions(
        (previous) =>
          previous.filter(
            (session) =>
              session.session_id !==
              sessionId
          )
      );

      if (
        activeSessionId === sessionId
      ) {
        setFocusedSource(null);
        setAttachment(null);
        setRetryFileRequired("");
        setActiveSessionId(null);
        setTurns([]);
        setQuestion("");
        setFormError("");
        setCopiedId(null);

        nextTurnId.current = 1;
      }

      if (
        editingSessionId === sessionId
      ) {
        setEditingSessionId(null);
        setEditingTitle("");
      }
    } catch (error) {
      setHistoryError(
        error instanceof Error
          ? error.message
          : "Không thể xóa hội thoại."
      );
    } finally {
      setSessionActionId(null);
    }
  };

  // ====================================================
  // [15] ĐIỀU HƯỚNG ĐẾN CITATION
  // ====================================================

  const jumpToCitation = (
    anchorId: string
  ) => {
    const target =
      document.getElementById(
        anchorId
      );

    if (!target) return;

    const attachmentSource = target.querySelector<HTMLDetailsElement>(".kd-chat__attachment-source");
    if (attachmentSource) attachmentSource.open = true;
    const trigger =
      target.querySelector<HTMLButtonElement>(
        ".kd-source-preview__trigger"
      );

    if (
      trigger &&
      trigger.getAttribute(
        "aria-expanded"
      ) === "false" &&
      !trigger.disabled
    ) {
      trigger.click();
    }

    target.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });

    target.classList.remove(
      "kd-chat__source-highlight"
    );

    void target.offsetWidth;

    target.classList.add(
      "kd-chat__source-highlight"
    );
  };

  // ====================================================
  // [16] GỬI CÂU HỎI
  // ====================================================

  const focusOnSource = (source: LibraryCitation) => {
    if (isNavigationDisabled) return;
    const doc = publicDocuments.find(item => Number(item.document_id) === Number(source.document_id));
    if (!doc) {
      setFormError("Tài liệu của nguồn này không còn trong danh sách được phép hỏi đáp.");
      questionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setSelectedSubjectKey(getSubjectKey(doc));
    setDocumentId(String(doc.document_id));
    setFocusedSource(source);
    setFormError("");
    setQuestion(previous => previous.trim() ? previous : "Giải thích chi tiết nội dung của nguồn này giúp tôi.");
    questionRef.current?.focus();
    questionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const sendQuestion = async () => {
    if (
      requestInProgress.current ||
      isNavigationDisabled
    ) {
      return;
    }

    const cleanQuestion =
      question.trim();

    const parsedDocumentId =
      Number(documentId);

    // Chỉ gửi tài liệu còn truy cập được.
    if (
      !selectedDocument ||
      !Number.isSafeInteger(
        parsedDocumentId
      ) ||
      parsedDocumentId <= 0
    ) {
      setFormError(
        "Vui lòng chọn tài liệu đang được phép truy cập."
      );
      return;
    }

    if (!cleanQuestion) {
      setFormError(
        "Vui lòng nhập câu hỏi."
      );
      return;
    }

    if (
      cleanQuestion.length > 1000
    ) {
      setFormError(
        "Câu hỏi không được vượt quá 1000 ký tự."
      );
      return;
    }

    if (retryFileRequired && (!attachment || attachment.name !== retryFileRequired)) {
      setFormError(`Vui lòng chọn lại PDF ${retryFileRequired} trước khi gửi lại câu hỏi.`);
      return;
    }
    const source = focusedSource && Number(focusedSource.document_id) === parsedDocumentId
      ? focusedSource : null;
    const turnId =
      nextTurnId.current++;

    const generation =
      generationRef.current;

    requestInProgress.current =
      true;

    setIsSending(true);
    setFormError("");
    setQuestion("");

    setTurns((previous) => [
      ...previous,
      {
        id: turnId,
        documentId:
          parsedDocumentId,
        question:
          cleanQuestion,
        ...(source ? { focusedSource: source } : {}),
        ...(attachment ? { attachmentName: attachment.name } : {}),
      },
    ]);

    try {
      const body = {
        document_id:
          parsedDocumentId,
        question:
          cleanQuestion,
        ...(role !== "ADMIN" ? (selectedClassId ? { class_id: Number(selectedClassId) } : { scope: "public" }) : {}),
        ...(source ? { source_chunk_id: source.chunk_id } : {}),
        ...(activeSessionId !== null
          ? {
              session_id:
                activeSessionId,
            }
          : {}),
      };

      let payload: string | FormData = JSON.stringify(body);
      if (attachment) {
        const form = new FormData();
        for (const [key, value] of Object.entries(body)) form.append(key, String(value));
        form.append("attachment", attachment);
        payload = form;
      }
      const response =
        await apiRequest<
          RagResponse
        >("/rag/ask", {
          method: "POST",
          token,
          body: payload,
        });

      if (
        generation !==
        generationRef.current
      ) {
        return;
      }

      const result = response.data;

      if (
        !response.success ||
        !result ||
        !Number.isSafeInteger(
          result.session_id
        ) ||
        result.session_id <= 0
      ) {
        throw new Error(
          response.message ||
            "Không nhận được kết quả lưu hội thoại."
        );
      }

      setTurns(
        (previous) =>
          previous.map(
            (turn) =>
              turn.id === turnId
                ? {
                    ...turn,
                    answer:
                      result.answer,
                    model:
                      result.model,
                    citations:
                      result.citations ??
                      [],
                  }
                : turn
          )
      );

      setRetryFileRequired("");
      setActiveSessionId(
        result.session_id
      );

      try {
        await refreshSessions();
      } catch {
        if (
          generation ===
          generationRef.current
        ) {
          setHistoryError(
            "Đã lưu câu trả lời nhưng chưa cập nhật được danh sách hội thoại."
          );
        }
      }
    } catch (error) {
      if (
        generation !==
        generationRef.current
      ) {
        return;
      }

      const errorMessage =
        error instanceof Error
          ? error.message
          : "Không thể gửi câu hỏi.";

      setTurns(
        (previous) =>
          previous.map(
            (turn) =>
              turn.id === turnId
                ? {
                    ...turn,
                    error:
                      errorMessage,
                  }
                : turn
          )
      );
    } finally {
      if (
        generation ===
        generationRef.current
      ) {
        requestInProgress.current =
          false;

        setIsSending(false);
      }
    }
  };

  // ====================================================
  // [17] FORM VÀ KEYBOARD
  // ====================================================

  const handleSubmit = (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    void sendQuestion();
  };

  const handleKeyDown = (
    event: KeyboardEvent<
      HTMLTextAreaElement
    >
  ) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      void sendQuestion();
    }
  };

  // ====================================================
  // [18] COPY / RETRY
  // ====================================================

  const copyAnswer = async (
    turn: ChatTurn
  ) => {
    if (!turn.answer) return;

    try {
      await navigator.clipboard.writeText(
        turn.answer
      );

      setCopiedId(turn.id);
    } catch {
      setFormError(
        "Không thể sao chép câu trả lời."
      );
    }
  };

  const prepareRetry = (
    turn: ChatTurn
  ) => {
    if (
      turn.documentId !== null
    ) {
      setDocumentId(
        String(turn.documentId)
      );
    }

    setFocusedSource(turn.focusedSource ?? null);
    setRetryFileRequired(turn.attachmentName ?? "");
    if (!turn.attachmentName || attachment?.name !== turn.attachmentName) setAttachment(null);
    setQuestion(turn.question);
    setFormError("");
  };

  const changeClassContext = (nextClassId: string) => {
    if (nextClassId === selectedClassId || isNavigationDisabled) return;
    setSelectedClassId(nextClassId);
    setSelectedSubjectKey("");
    setDocumentId("");
    setFocusedSource(null);
    setAttachment(null);
    setRetryFileRequired("");
    setActiveSessionId(null);
    setTurns([]);
    setQuestion("");
    setFormError("");
    setHistoryError("");
    setCopiedId(null);
    nextTurnId.current = 1;
  };

  // ====================================================
  // [19] GIAO DIỆN
  // ====================================================

  const selectedClass = classrooms.find(item => String(item.class_id) === selectedClassId);

  return (
    <section
      className={`kd-chat kd-chat--modern${historyHidden ? " kd-chat--history-hidden" : ""}`}
      aria-label="Kdocument AI"
    >
      {/* HEADER */}

      <header className="kd-chat__header">
        <div className="kd-chat__brand">
          <button type="button" className="kd-chat__icon-button" title={historyHidden ? "Mở lịch sử" : "Thu gọn lịch sử"} aria-label={historyHidden ? "Mở lịch sử" : "Thu gọn lịch sử"} aria-expanded={!historyHidden} onClick={() => setHistoryHidden(v => !v)}>☰</button>
          <div className="kd-chat__brand-icon">✦</div>
          <div><h2>Kdocument AI</h2><p className="kd-chat__subtitle">{role === "ADMIN" ? "Trợ lý hệ thống · Hỏi đáp có nguồn" : selectedClass ? `Trợ lý lớp ${selectedClass.class_name} · Hỏi đáp có nguồn` : "Trợ lý thư viện công khai · Hỏi đáp có nguồn"}</p></div>
        </div>
        <button type="button" className="kd-chat__header-new" onClick={startNewChat} disabled={isNavigationDisabled}>＋ Chat mới</button>
      </header>

      {/* SIDEBAR + CONVERSATION */}

      <div className="kd-chat__workspace">
        {/* ============================================== */}
        {/* [20] LỊCH SỬ HỘI THOẠI */}
        {/* ============================================== */}

        <aside
          className="kd-chat__history"
          aria-label="Lịch sử hội thoại AI"
        >
          <div className="kd-chat__history-header">
            <h3>Lịch sử hội thoại</h3>

            <button
              type="button"
              className="kd-chat__new-chat"
              onClick={startNewChat}
              disabled={isNavigationDisabled}
            >
              + Chat mới
            </button>
          </div>

          <input className="kd-chat__history-search" type="search" aria-label="Tìm hội thoại" placeholder="Tìm hội thoại..." value={historySearch} onChange={e => setHistorySearch(e.target.value)} />
          {historyError && (
            <p
              className="kd-chat__history-error"
              role="alert"
            >
              {historyError}
            </p>
          )}

          {isHistoryLoading && (
            <p className="kd-chat__history-muted">
              Đang tải lịch sử...
            </p>
          )}

          {!isHistoryLoading &&
            sessions.length === 0 && (
              <p className="kd-chat__history-muted">
                Chưa có cuộc trò chuyện nào.
              </p>
            )}

          <div className="kd-chat__history-list">
            {sessions.filter(session => session.title.toLocaleLowerCase("vi").includes(historySearch.trim().toLocaleLowerCase("vi"))).map(
              (session) => (
                <div
                  key={
                    session.session_id
                  }
                  className={
                    "kd-chat__history-row" +
                    (activeSessionId ===
                    session.session_id
                      ? " kd-chat__history-row--active"
                      : "")
                  }
                >
                  {editingSessionId ===
                  session.session_id ? (
                    <div className="kd-chat__history-editor">
                      <input
                        type="text"
                        maxLength={255}
                        value={
                          editingTitle
                        }
                        aria-label="Tên hội thoại mới"
                        onChange={(
                          event
                        ) =>
                          setEditingTitle(
                            event.target.value
                          )
                        }
                        onKeyDown={(
                          event
                        ) => {
                          if (
                            event.key ===
                            "Enter"
                          ) {
                            event.preventDefault();

                            void renameSession(
                              session.session_id
                            );
                          }

                          if (
                            event.key ===
                            "Escape"
                          ) {
                            setEditingSessionId(
                              null
                            );

                            setEditingTitle(
                              ""
                            );
                          }
                        }}
                        disabled={
                          isNavigationDisabled
                        }
                      />

                      <div className="kd-chat__history-actions">
                        <button
                          type="button"
                          onClick={() =>
                            void renameSession(
                              session.session_id
                            )
                          }
                          disabled={
                            isNavigationDisabled
                          }
                        >
                          Lưu
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setEditingSessionId(
                              null
                            );

                            setEditingTitle(
                              ""
                            );
                          }}
                          disabled={
                            isNavigationDisabled
                          }
                        >
                          Hủy
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="kd-chat__history-select"
                        onClick={() =>
                          void openSession(
                            session.session_id
                          )
                        }
                        disabled={
                          isNavigationDisabled
                        }
                        aria-current={
                          activeSessionId ===
                          session.session_id
                            ? "true"
                            : undefined
                        }
                      >
                        <span className="kd-chat__history-title">
                          {session.title}
                        </span>


                      </button>

                      <details className="kd-chat__history-menu"><summary aria-label="Thao tác hội thoại" title="Thao tác hội thoại">⋯</summary>
                      <div className="kd-chat__history-actions">
                        <button
                          type="button"
                          disabled={
                            isNavigationDisabled
                          }
                          onClick={() => {
                            setEditingSessionId(
                              session.session_id
                            );

                            setEditingTitle(
                              session.title
                            );

                            setHistoryError(
                              ""
                            );
                          }}
                        >
                          Đổi tên
                        </button>

                        <button
                          type="button"
                          className="kd-chat__history-delete"
                          disabled={
                            isNavigationDisabled
                          }
                          onClick={() =>
                            void deleteSession(
                              session.session_id
                            )
                          }
                        >
                          Xóa
                        </button>
                      </div></details>
                    </>
                  )}
                </div>
              )
            )}
          </div>
        </aside>

        {/* ============================================== */}
        {/* [21] KHU VỰC HỘI THOẠI */}
        {/* ============================================== */}

        <div className="kd-chat__conversation">
          <div
            className="kd-chat__messages"
            ref={messagesRef}
          >
            {isSessionLoading && (
              <div className="kd-chat__empty">
                <p>
                  Đang mở cuộc hội thoại...
                </p>
              </div>
            )}

            {!isSessionLoading &&
              turns.length === 0 && (
                <div className="kd-chat__empty">
                  <div className="kd-chat__empty-icon">
                    ✦
                  </div>

                  <h3>
                    Hôm nay bạn muốn học gì?
                  </h3>

                  <p>
                    Chọn học liệu, đặt câu hỏi hoặc đính kèm PDF để cùng phân tích.
                  </p>
                  <div className="kd-chat__suggestions">
                    {[["Tóm tắt tài liệu", "Tóm tắt các kiến thức trọng tâm của tài liệu."], ["Giải bài tập", "Giải thích và giải một bài tập ví dụ trong tài liệu."], ["Giải thích kiến thức", "Giải thích các khái niệm chính kèm ví dụ."], ["Ôn tập bài học", "Đưa ra các câu hỏi ôn tập dựa trên tài liệu."]].map(([title, prompt]) => <button key={title} type="button" disabled={isNavigationDisabled} onClick={() => { setQuestion(prompt); questionRef.current?.focus(); }}>{title}<small>↗</small></button>)}
                  </div>
                </div>
              )}

            {!isSessionLoading &&
              turns.map((turn) => (
                <div
                  className="kd-chat__turn"
                  key={turn.id}
                >
                  {/* USER MESSAGE */}

                  <div className="kd-chat__user-row">
                    <div className="kd-chat__user-message">
                      <span className="kd-chat__message-label">
                        Bạn
                        {turn.documentId !==
                        null
                          ? ` · ${
                              publicDocuments.find(
                                (doc) =>
                                  doc.document_id ===
                                  turn.documentId
                              )?.title ??
                              `Tài liệu ${turn.documentId}`
                            }`
                          : ""}
                      </span>

                      {turn.attachmentName && <span className="kd-chat__attachment-chip">📎 {turn.attachmentName}</span>}
                      <p>
                        {turn.question}
                        {turn.focusedSource && (
                          <small className="kd-chat__focused-turn">Hỏi theo nguồn · Chunk #{turn.focusedSource.chunk_id}</small>
                        )}
                      </p>
                    </div>
                  </div>

                  {/* AI MESSAGE */}

                  {turn.answer !==
                    undefined && (
                    <article className="kd-chat__assistant-message">
                      <div className="kd-chat__assistant-name">
                        <span className="kd-chat__sparkle">
                          ✦
                        </span>

                        Kdocument AI
                      </div>

                      <div className="kd-chat__markdown">
                        <Markdown
                          remarkPlugins={[
                            remarkGfm,
                          ]}
                          components={{
                            a: ({
                              href,
                              children,
                            }) => {
                              const match =
                                href?.match(
                                  /^#kd-source-(\d+)-(\d+)$/
                                );

                              if (match) {
                                const linkedTurnId =
                                  Number(
                                    match[1]
                                  );

                                const sourceNumber =
                                  Number(
                                    match[2]
                                  );

                                const valid =
                                  linkedTurnId ===
                                    turn.id &&
                                  (
                                    turn.citations ??
                                    []
                                  ).some(
                                    (
                                      citation
                                    ) =>
                                      citation.source_number ===
                                      sourceNumber
                                  );

                                if (
                                  valid
                                ) {
                                  const anchorId =
                                    match[0].slice(
                                      1
                                    );

                                  return (
                                    <a
                                      href={
                                        match[0]
                                      }
                                      className="kd-chat__citation-link"
                                      onClick={(
                                        event
                                      ) => {
                                        event.preventDefault();

                                        jumpToCitation(
                                          anchorId
                                        );
                                      }}
                                    >
                                      {children}
                                    </a>
                                  );
                                }
                              }

                              return (
                                <a
                                  href={
                                    href
                                  }
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  {children}
                                </a>
                              );
                            },
                          }}
                        >
                          {linkifyCitations(
                            turn.answer,
                            turn.citations ??
                              [],
                            turn.id
                          )}
                        </Markdown>
                      </div>

                      {/* SOURCES */}

                      {turn.citations &&
                        turn.citations
                          .length > 0 && (
                          <div className="kd-chat__sources">
                            <h4>
                              Nguồn tham khảo
                            </h4>

                            <div className="kd-chat__source-list">
                              {turn.citations.map(
                                (
                                  source
                                ) => {
                                  const anchorId =
                                    `kd-source-${turn.id}-${source.source_number}`;

                                  return (
                                    <div
                                      id={
                                        anchorId
                                      }
                                      key={
                                        source.source_number
                                      }
                                    >
                                      {source.source_type === "attachment" ? (
                                        <details className="kd-chat__attachment-source">
                                          <summary>[NGUỒN {source.source_number}] · PDF đính kèm · {source.file_name} · Trang {source.page_number}</summary>
                                          <div>{source.excerpt}</div>
                                          <small>Đoạn văn bản được dùng trong lượt hỏi; file gốc không lưu trên máy chủ.</small>
                                        </details>
                                      ) : <SourcePreview
                                        documentTitle={publicDocuments.find(doc => Number(doc.document_id) === Number(source.document_id))?.title}
                                        citation={
                                          source
                                        }
                                        token={
                                          token
                                        }
                                        onAskSource={() => focusOnSource(source)}
                                        askDisabled={isNavigationDisabled}
                                      />}
                                    </div>
                                  );
                                }
                              )}
                            </div>
                          </div>
                        )}

                      {/* ANSWER FOOTER */}

                      <div className="kd-chat__answer-footer">
                        {turn.model && <details className="kd-chat__model"><summary>Thông tin câu trả lời</summary><span>Model: {turn.model}</span></details>}

                        <button
                          type="button"
                          className="kd-chat__copy-button"
                          onClick={() =>
                            void copyAnswer(
                              turn
                            )
                          }
                        >
                          {copiedId ===
                          turn.id
                            ? "✓ Đã sao chép"
                            : "Sao chép"}
                        </button>
                      </div>
                    </article>
                  )}

                  {/* AI LOADING */}

                  {pendingTurnId ===
                    turn.id &&
                    turn.answer ===
                      undefined &&
                    !turn.error && (
                      <div
                        className="kd-chat__thinking"
                        role="status"
                        aria-live="polite"
                      >
                        <span className="kd-chat__sparkle">
                          ✦
                        </span>

                        <span>
                          {turn.attachmentName ? "Đang đọc PDF đính kèm và tìm nguồn học liệu..." : "Đang tìm thông tin trong tài liệu..."}
                        </span>

                        <span className="kd-chat__thinking-dots">
                          <i />
                          <i />
                          <i />
                        </span>
                      </div>
                    )}

                  {/* ERROR */}

                  {turn.error && (
                    <div
                      className="kd-chat__error-message"
                      role="alert"
                    >
                      <p>
                        {turn.error}
                      </p>

                      <button
                        type="button"
                        onClick={() =>
                          prepareRetry(
                            turn
                          )
                        }
                      >
                        Điền lại câu hỏi
                      </button>
                    </div>
                  )}
                </div>
              ))}
          </div>

          {/* ============================================ */}
          {/* [22] FORM CHỌN TÀI LIỆU VÀ HỎI AI */}
          {/* ============================================ */}

          <form
            className="kd-chat__composer"
            onSubmit={handleSubmit}
          >
            <div className="kd-chat__composer-tools">
              <button type="button" className="kd-chat__doc-toggle" onClick={() => setShowDocuments(v => !v)} aria-expanded={showDocuments || !selectedDocument}>{selectedDocument ? `▤ ${selectedDocument.title}` : "▤ Chọn học liệu gốc"} {showDocuments ? "▴" : "▾"}</button>
              <span className="kd-chat__composer-caption">{attachment ? "Đối chiếu 2 tài liệu" : "Hỏi theo học liệu"}</span>
            </div>
            <div
              hidden={Boolean(selectedDocument) && !showDocuments}
              className="kd-chat__document-field"
              style={{
                display: "grid",
                alignItems: "stretch",
                gap: 10,
              }}
            >
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    "repeat(auto-fit, minmax(min(100%, 230px), 1fr))",
                  gap: 12,
                  width: "100%",
                }}
              >
                {role !== "ADMIN" && (
                  <label htmlFor="kd-chat-class" style={{ display: "grid", gap: 6, minWidth: 0 }}>
                    <span>Không gian học liệu</span>
                    <select
                      id="kd-chat-class"
                      value={selectedClassId}
                      style={documentSelectStyle}
                      onChange={event => changeClassContext(event.target.value)}
                      disabled={isNavigationDisabled || isClassesLoading}
                    >
                      <option value="">Thư viện công khai</option>
                      {classrooms.map(item => (
                        <option key={item.class_id} value={item.class_id}>
                          {item.subject_code} · {item.class_name}
                        </option>
                      ))}
                    </select>
                    <small className="kd-chat__document-hint">
                      {isClassesLoading ? "Đang tải lớp học..." : selectedClass
                        ? `${selectedClass.subject_name} · ${selectedClass.status === "ARCHIVED" ? "Lớp đã lưu trữ · chỉ đọc" : "Lớp học của bạn"}`
                        : "Chỉ dùng tài liệu công khai toàn hệ thống."}
                    </small>
                  </label>
                )}

                {/* CHỌN MÔN HỌC */}

                <label
                  htmlFor="kd-chat-subject"
                  style={{
                    display: "grid",
                    gap: 6,
                    minWidth: 0,
                  }}
                >
                  <span>
                    Môn học
                  </span>

                  <select
                    id="kd-chat-subject"
                    value={
                      selectedSubjectKey
                    }
                    style={
                      documentSelectStyle
                    }
                    onChange={(
                      event
                    ) => {
                      setFocusedSource(null);
                      setSelectedSubjectKey(
                        event.target.value
                      );

                      setDocumentId(
                        ""
                      );

                      setFormError(
                        ""
                      );
                    }}
                    disabled={
                      isNavigationDisabled ||
                      isDocumentsLoading
                    }
                  >
                    <option value="">
                      {isDocumentsLoading
                        ? "Đang tải môn học..."
                        : "Chọn môn học..."}
                    </option>

                    {subjectOptions.map(
                      ([
                        key,
                        name,
                      ]) => (
                        <option
                          key={
                            key
                          }
                          value={
                            key
                          }
                        >
                          {name}
                        </option>
                      )
                    )}
                  </select>
                </label>

                {/* CHỌN TÀI LIỆU */}

                <label
                  htmlFor="kd-chat-document"
                  style={{
                    display: "grid",
                    gap: 6,
                    minWidth: 0,
                  }}
                >
                  <span>
                    Tài liệu tham khảo
                  </span>

                  <select
                    id="kd-chat-document"
                    value={
                      documentId
                    }
                    style={
                      documentSelectStyle
                    }
                    onChange={(
                      event
                    ) => {
                      setFocusedSource(null);
                      setDocumentId(
                        event.target.value
                      );

                      setFormError(
                        ""
                      );
                    }}
                    disabled={
                      isNavigationDisabled ||
                      isDocumentsLoading ||
                      !selectedSubjectKey
                    }
                  >
                    <option value="">
                      {!selectedSubjectKey
                        ? "Chọn môn học trước..."
                        : documentsInSubject.length ===
                            0
                          ? (selectedClassId ? "Chưa có học liệu trong lớp này" : "Chưa có tài liệu công khai")
                          : "Chọn tài liệu theo tên..."}
                    </option>

                    {/* Tài liệu trong lịch sử
                        có thể không còn công khai. */}

                    {documentId &&
                      !selectedDocument && (
                        <option
                          value={
                            documentId
                          }
                          disabled
                        >
                          Tài liệu #{documentId} không còn trong phạm vi được phép
                        </option>
                      )}

                    {documentsInSubject.map(
                      (doc) => (
                        <option
                          key={
                            doc.document_id
                          }
                          value={
                            doc.document_id
                          }
                        >
                          {doc.title}
                        </option>
                      )
                    )}
                  </select>
                </label>
              </div>

              {/* THÔNG TIN */}

              {classesError && role !== "ADMIN" ? (
                <span className="kd-chat__document-hint" role="alert">{classesError}</span>
              ) : documentsError ? (
                <span
                  className="kd-chat__document-hint"
                  role="alert"
                >
                  {documentsError}
                </span>
              ) : (
                <span className="kd-chat__document-hint">
                  {isDocumentsLoading
                    ? "Đang tải tài liệu..."
                    : selectedClassId
                      ? `${publicDocuments.length} học liệu được phép dùng trong lớp này`
                      : `${publicDocuments.length} tài liệu công khai đã sẵn sàng`}
                  {" · "}
                  <button
                    type="button"
                    onClick={() =>
                      setDocumentsReloadKey(
                        (current) =>
                          current + 1
                      )
                    }
                    disabled={
                      isDocumentsLoading ||
                      isNavigationDisabled
                    }
                    style={{
                      background:
                        "transparent",
                      border: 0,
                      padding: 0,
                      color:
                        "#7653bd",
                      font:
                        "inherit",
                      fontWeight: 700,
                      cursor:
                        "pointer",
                    }}
                  >
                    Làm mới
                  </button>
                </span>
              )}
            </div>

            {/* CÂU HỎI */}
            {focusedSource && Number(focusedSource.document_id) === Number(documentId) && (
              <div className="kd-chat__focused-source" role="status">
                <span>Đang hỏi theo nguồn · {focusedSource.page_number != null ? `Trang ${focusedSource.page_number} · ` : ""}Chunk #{focusedSource.chunk_id}</span>
                <button type="button" onClick={() => setFocusedSource(null)} disabled={isNavigationDisabled}>Bỏ chọn ×</button>
              </div>
            )}

            {retryFileRequired && !attachment && <div className="kd-chat__attachment-chip"><span>Chọn lại PDF: {retryFileRequired}</span><button type="button" onClick={() => setRetryFileRequired("")}>Bỏ yêu cầu</button></div>}
            {attachment && <div className="kd-chat__attachment-chip"><span>📎 {attachment.name} · {(attachment.size / 1048576).toFixed(1)} MB</span><button type="button" aria-label="Bỏ PDF đính kèm" disabled={isNavigationDisabled} onClick={() => { setAttachment(null); setRetryFileRequired(""); }}>×</button></div>}
            <input ref={attachmentInput} type="file" accept=".pdf,application/pdf" hidden onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              if (!/\.pdf$/i.test(file.name) || file.size === 0 || file.size > 10 * 1024 * 1024) { setFormError("Chọn PDF hợp lệ, tối đa 10 MB."); return; }
              setAttachment(file); setFormError("");
            }} />
            <label
              className="kd-chat__question-label"
              htmlFor="kd-question"
            >
              Câu hỏi của bạn
            </label>

            <textarea
              id="kd-question"
              ref={questionRef}
              rows={2}
              maxLength={1000}
              value={question}
              onChange={(event) =>
                setQuestion(
                  event.target.value
                )
              }
              onKeyDown={
                handleKeyDown
              }
              placeholder="Hỏi Kdocument AI về tài liệu học tập..."
              disabled={
                isNavigationDisabled
              }
            />

            {/* FORM ERROR */}

            {formError && (
              <p
                className="kd-chat__form-error"
                role="alert"
              >
                {formError}
              </p>
            )}

            {/* FOOTER */}

            <div className="kd-chat__composer-footer">
              <button type="button" className="kd-chat__icon-button kd-chat__attach-button" title="Đính kèm PDF riêng (10 MB, 100 trang)" aria-label="Đính kèm PDF riêng" disabled={isNavigationDisabled} onClick={() => attachmentInput.current?.click()}>＋</button>
              <div className="kd-chat__keyboard-hint">
                <span>
                  {question.length}
                  /1000 ký tự
                </span>

                <span>
                  Enter để gửi · Shift + Enter xuống dòng
                </span>
              </div>

              <button
                className="kd-chat__send-button"
                type="submit"
                disabled={
                  isNavigationDisabled ||
                  isDocumentsLoading ||
                  !selectedDocument ||
                  !question.trim()
                }
              >
                {isSending
                  ? "Đang gửi..."
                  : "Gửi"}

                <span
                  aria-hidden="true"
                >
                  ➤
                </span>
              </button>
            </div>

            <p className="kd-chat__disclaimer">
              AI có thể mắc lỗi. Hãy đối chiếu với tài liệu gốc. PDF đính kèm được gửi khi hỏi; đoạn liên quan được gửi tới nhà cung cấp AI và có thể lưu trong lịch sử riêng. Tối đa 10 MB / 100 trang, không lưu file gốc.
            </p>
          </form>
        </div>
      </div>
    </section>
  );
}
