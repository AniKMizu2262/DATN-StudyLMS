
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { apiRequest } from "../services/api";
import SourcePreview from "./SourcePreview";

import "./RagChat.css";

// ======================================================
// KDOCUMENT - DAY21
// RAG CHAT + DOCUMENT SELECTOR
//
// - Chọn môn học theo tên
// - Chọn tài liệu theo tên
// - Dùng cho STUDENT và TEACHER
// - Giữ lịch sử chat và citations
// - Backend tiếp tục kiểm tra quyền truy cập
// ======================================================

interface Citation {
  source_number: number;
  document_id: number;
  chunk_id: number;
  page_number: number | null;
  score?: number;
}

interface RagResponse {
  success: boolean;
  message?: string;
  data?: {
    session_id: number;
    document_id: number;
    answer: string;
    model: string | null;
    citations: Citation[];
  };
}

interface ChatSession {
  session_id: number;
  subject_id: number | null;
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
}

interface RagChatProps {
  token: string;
  // DAY23_AI_HANDOFF
  initialDocumentId?: number | null;
}

interface PublicDocument {
  document_id: number;
  subject_id: number | null;
  subject_code?: string | null;
  subject_name?: string | null;
  title: string;
}

interface PublicDocumentsResponse {
  success: boolean;
  message?: string;
  data?: PublicDocument[];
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
  initialDocumentId = null,
}: RagChatProps) {
  // ====================================================
  // [03.1] DOCUMENT SELECTOR
  // ====================================================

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
    setActiveSessionId(null);
    setTurns([]);
    setQuestion("");
    setFormError("");

    // Chọn đúng tài liệu từ thư viện.
    setDocumentId(String(initialDocumentId));

    nextTurnId.current = 1;
  }, [initialDocumentId, isHistoryLoading]);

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
        const response =
          await apiRequest<
            PublicDocumentsResponse
          >("/documents/accessible", {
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
  }, [token, documentsReloadKey]);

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
        setActiveSessionId(null);
        setQuestion("");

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
            list.data.length === 0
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
  }, [token]);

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
      setActiveSessionId(sessionId);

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
      window.confirm(
        `Xóa hội thoại #${sessionId}?\n\n` +
          "Các tin nhắn trong phiên cũng sẽ bị xóa."
      );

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
      },
    ]);

    try {
      const body = {
        document_id:
          parsedDocumentId,
        question:
          cleanQuestion,
        ...(activeSessionId !== null
          ? {
              session_id:
                activeSessionId,
            }
          : {}),
      };

      const response =
        await apiRequest<
          RagResponse
        >("/rag/ask", {
          method: "POST",
          token,
          body: JSON.stringify(
            body
          ),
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

    setQuestion(turn.question);
    setFormError("");
  };

  // ====================================================
  // [19] GIAO DIỆN
  // ====================================================

  return (
    <section
      className="kd-chat"
      aria-label="Kdocument AI"
    >
      {/* HEADER */}

      <header className="kd-chat__header">
        <div className="kd-chat__brand">
          <div className="kd-chat__brand-icon">
            ✦
          </div>

          <div>
            <p className="kd-chat__eyebrow">
              TRỢ LÝ HỌC TẬP
            </p>

            <h2>Kdocument AI</h2>

            <p className="kd-chat__subtitle">
              Hỏi đáp dựa trên tài liệu học tập
              có nguồn tham khảo.
            </p>
          </div>
        </div>

        <span className="kd-chat__badge">
          RAG
        </span>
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
            {sessions.map(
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

                        <span className="kd-chat__history-id">
                          Phiên #
                          {session.session_id}
                        </span>
                      </button>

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
                      </div>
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
                    Bạn muốn tìm hiểu điều gì?
                  </h3>

                  <p>
                    Chọn môn học và tài liệu,
                    sau đó đặt câu hỏi.
                    Kdocument AI sẽ lưu
                    lịch sử hội thoại.
                  </p>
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

                      <p>
                        {turn.question}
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
                                        `${source.document_id}-` +
                                        `${source.chunk_id}-` +
                                        `${source.source_number}`
                                      }
                                    >
                                      <SourcePreview
                                        citation={
                                          source
                                        }
                                        token={
                                          token
                                        }
                                      />
                                    </div>
                                  );
                                }
                              )}
                            </div>
                          </div>
                        )}

                      {/* ANSWER FOOTER */}

                      <div className="kd-chat__answer-footer">
                        <span className="kd-chat__model">
                          {turn.model
                            ? `Model: ${turn.model}`
                            : ""}
                        </span>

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
                          Đang tìm thông tin trong tài liệu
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
            <div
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
                          ? "Chưa có tài liệu công khai"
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
                          Tài liệu #
                          {documentId}
                          {" "}
                          không còn trong thư viện công khai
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

              {documentsError ? (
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

            <label
              className="kd-chat__question-label"
              htmlFor="kd-question"
            >
              Câu hỏi của bạn
            </label>

            <textarea
              id="kd-question"
              rows={3}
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
              placeholder="Ví dụ: Tài liệu này giải thích điều gì?"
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
                  : "Gửi câu hỏi"}

                <span
                  aria-hidden="true"
                >
                  ➤
                </span>
              </button>
            </div>

            <p className="kd-chat__disclaimer">
              Lịch sử được lưu theo tài khoản.
              Quyền truy cập tài liệu được kiểm tra
              trên backend.
            </p>
          </form>
        </div>
      </div>
    </section>
  );
}
