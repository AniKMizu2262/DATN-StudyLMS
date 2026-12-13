
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import type { Viewer } from "@embedpdf/viewer-react";
import { AnnotationTransfer } from "@embedpdf/react/annotation";
import { confirmAction } from "./confirmAction";
import { apiUrl } from "../services/api";
const EmbedPDFViewer = lazy(async () => {
  const module = await import("@embedpdf/viewer-react");
  return { default: module.PDFViewer };
});

interface Props {
  token: string;
  documentId: number;
  title: string;
  onClose: () => void;
}

type SyncState =
  | "loading"
  | "ready"
  | "dirty"
  | "saving"
  | "saved"
  | "error";

// ======================================================
// DAY23 - PDF READER + PERSONAL ANNOTATION AUTOSAVE
// ======================================================

export default function PdfAnnotationReader({
  token,
  documentId,
  title,
  onClose,
}: Props) {
  const [pdfUrl, setPdfUrl] =
    useState<string | null>(null);

  const [pdfLoading, setPdfLoading] =
    useState(true);

  const [pdfError, setPdfError] =
    useState("");

  const [syncError, setSyncError] =
    useState("");

  const [syncState, setSyncState] =
    useState<SyncState>("loading");

  const [ready, setReady] =
    useState(false);

  const [closing, setClosing] =
    useState(false);

  const viewerRef = useRef<Viewer | null>(null);

  const stopWatchRef =
    useRef<(() => void) | null>(null);

  const stopEventsRef =
    useRef<Array<() => void>>([]);

  const startedRef = useRef(false);
  const initializedRef = useRef(false);
  const closeInProgressRef = useRef(false);

  const timerRef =
    useRef<ReturnType<typeof setTimeout> | null>(null);

  const editVersionRef = useRef(0);
  const savedVersionRef = useRef(0);

  const saveQueueRef = useRef<Promise<boolean>>(
    Promise.resolve(true)
  );

  // ====================================================
  // [01] LƯU BUNDLE VÀO MYSQL
  // Xếp hàng để tránh các lần lưu ghi đè lẫn nhau.
  // ====================================================

  const saveDraft = useCallback(
    (): Promise<boolean> => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }

      const job = saveQueueRef.current.then(
        async () => {
          const viewer = viewerRef.current;

          if (
            !viewer ||
            !initializedRef.current
          ) {
            return false;
          }

          const targetVersion =
            editVersionRef.current;

          setSyncState("saving");
          setSyncError("");

          try {
            const annotations =
              viewer.get("annotation");

            const bundle =
              AnnotationTransfer.stringify(
                await annotations.export()
              );

            const response = await fetch(
              apiUrl(`/documents/${documentId}/annotations`),
              {
                method: "PUT",
                headers: {
                  Authorization: `Bearer ${token}`,
                  "Content-Type":
                    "text/plain; charset=utf-8",
                },
                body: bundle,
              }
            );

            if (!response.ok) {
              const body = await response
                .json()
                .catch(() => null);

              throw new Error(
                body?.message ||
                  `Không lưu được ghi chú (HTTP ${response.status}).`
              );
            }

            savedVersionRef.current =
              targetVersion;

            if (
              editVersionRef.current ===
              targetVersion
            ) {
              setSyncState("saved");
            } else {
              setSyncState("dirty");

              if (timerRef.current) {
                clearTimeout(timerRef.current);
              }

              timerRef.current = setTimeout(
                () => {
                  void saveDraft();
                },
                1500
              );
            }

            return true;
          } catch (err) {
            setSyncState("error");

            setSyncError(
              err instanceof Error
                ? err.message
                : "Lưu ghi chú thất bại."
            );

            return false;
          }
        }
      );

      saveQueueRef.current = job;

      return job;
    },
    [token, documentId]
  );

  // ====================================================
  // [02] TỰ LƯU SAU KHI CHỈNH SỬA
  // ====================================================

  const markDirty = useCallback(() => {
    editVersionRef.current += 1;

    setSyncState("dirty");

    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    timerRef.current = setTimeout(() => {
      void saveDraft();
    }, 2000);
  }, [saveDraft]);

  // ====================================================
  // [03] KHÔI PHỤC GHI CHÚ TỪ TÀI KHOẢN
  // Chỉ bật autosave sau khi khôi phục hoàn tất.
  // ====================================================

  const hydrate = useCallback(
    async (viewer: Viewer) => {
      try {
        const response = await fetch(
          apiUrl(`/documents/${documentId}/annotations`),
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        const body = await response
          .json()
          .catch(() => null);

        if (
          !response.ok ||
          body?.success !== true
        ) {
          throw new Error(
            body?.message ||
              `Không tải được ghi chú (${response.status}).`
          );
        }

        const annotation =
          viewer.get("annotation");

        const bundle =
          body?.data?.bundle;

        if (
          typeof bundle === "string" &&
          bundle.length > 0
        ) {
          await annotation.import(
            await AnnotationTransfer.parse(bundle),
            {
              pages: "same",
              attribution: "stamp",
            }
          );
        }

        // Sau khi import xong mới đăng ký sự kiện.
        stopEventsRef.current = [
          annotation.onCreated(({ origin }) => {
            if (origin.kind === "local") {
              markDirty();
            }
          }),

          annotation.onUpdated(({ origin }) => {
            if (origin.kind === "local") {
              markDirty();
            }
          }),

          annotation.onDeleted(({ origin }) => {
            if (origin.kind === "local") {
              markDirty();
            }
          }),

          annotation.onReordered(({ origin }) => {
            if (origin.kind === "local") {
              markDirty();
            }
          }),
        ];

        initializedRef.current = true;

        setReady(true);
        setSyncState("ready");
        setSyncError("");
      } catch (err) {
        setSyncState("error");

        setSyncError(
          err instanceof Error
            ? err.message
            : "Không khôi phục được ghi chú."
        );

        // Không cho sửa khi chưa tải được
        // ghi chú cũ, tránh ghi đè bản MySQL.
        setReady(false);
      }
    },
    [token, documentId, markDirty]
  );

  // ====================================================
  // [04] EMBEDPDF VIEWER READY
  // ====================================================

  const onViewerReady = useCallback(
    (viewer: Viewer) => {
      if (viewerRef.current !== viewer) {
        stopWatchRef.current?.();

        stopEventsRef.current.forEach(
          (stop) => stop()
        );

        stopEventsRef.current = [];

        startedRef.current = false;
        initializedRef.current = false;

        viewerRef.current = viewer;
      }

      stopWatchRef.current = viewer.watch(
        () =>
          viewer.get("annotation").getStatus(),

        (status) => {
          if (
            status === "ready" &&
            !startedRef.current
          ) {
            startedRef.current = true;

            void hydrate(viewer);
          }
        },

        { immediate: true }
      );
    },
    [hydrate]
  );

  // ====================================================
  // [05] TẢI PDF GỐC BẰNG JWT
  // ====================================================

  useEffect(() => {
    const controller = new AbortController();

    let objectUrl: string | null = null;

    const load = async () => {
      setPdfLoading(true);
      setPdfError("");

      try {
        const response = await fetch(
          apiUrl(`/documents/${documentId}/download`),
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
            signal: controller.signal,
          }
        );

        if (!response.ok) {
          const body = await response
            .json()
            .catch(() => null);

          throw new Error(
            body?.message ||
              `Không thể mở PDF (HTTP ${response.status}).`
          );
        }

        const blob = await response.blob();

        if (!blob.size) {
          throw new Error(
            "PDF không có dữ liệu."
          );
        }

        if (controller.signal.aborted) {
          return;
        }

        objectUrl = URL.createObjectURL(
          new Blob([blob], {
            type: "application/pdf",
          })
        );

        setPdfUrl(objectUrl);
      } catch (err) {
        if (!controller.signal.aborted) {
          setPdfError(
            err instanceof Error
              ? err.message
              : "Không tải được PDF."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setPdfLoading(false);
        }
      }
    };

    void load();

    return () => {
      controller.abort();

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [token, documentId]);

  // ====================================================
  // [06] KHÓA CUỘN VÀ CLEANUP
  // ====================================================

  useEffect(() => {
    const previous =
      document.body.style.overflow;

    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow =
        previous;

      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }

      stopWatchRef.current?.();

      stopEventsRef.current.forEach(
        (stop) => stop()
      );

      stopEventsRef.current = [];
      viewerRef.current = null;
    };
  }, []);

  // ====================================================
  // [07] ĐÓNG & LƯU
  // Không đóng nếu lần lưu thất bại.
  // ====================================================

  const closeAndSave = async () => {
    if (closeInProgressRef.current) {
      return;
    }

    if (!initializedRef.current) {
      if (
        pdfError ||
        syncState === "error"
      ) {
        onClose();
      }

      return;
    }

    // Không export/gửi lại bundle nếu không có thay đổi chưa lưu.
    if (savedVersionRef.current === editVersionRef.current) {
      onClose();
      return;
    }

    closeInProgressRef.current = true;
    setClosing(true);

    try {
      let ok = await saveDraft();

      if (
        ok &&
        savedVersionRef.current !==
          editVersionRef.current
      ) {
        ok = await saveDraft();
      }

      if (
        ok &&
        savedVersionRef.current ===
          editVersionRef.current
      ) {
        onClose();
      } else {
        setSyncState("error");

        setSyncError((previous) =>
          previous || "Chưa lưu xong. Trình đọc vẫn mở để bạn thử lại."
        );
      }
    } finally {
      closeInProgressRef.current = false;
      setClosing(false);
    }
  };

  // Chỉ thoát khi người dùng chấp nhận bỏ phần thay đổi chưa lưu.
  const closeWithoutSaving = async () => {
    if (closeInProgressRef.current) return;
    closeInProgressRef.current = true;
    setClosing(true);
    try {
      const accepted = await confirmAction(
        "Phần ghi chú chưa lưu có thể bị mất. Bạn vẫn muốn đóng trình đọc?",
        { title: "Đóng không lưu", confirmLabel: "Đóng không lưu", tone: "danger" }
      );
      if (!accepted) return;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      onClose();
    } finally {
      closeInProgressRef.current = false;
      setClosing(false);
    }
  };

  const statusLabel: Record<
    SyncState,
    string
  > = {
    loading: "Đang khôi phục ghi chú...",
    ready: "Sẵn sàng · Tự lưu khi chỉnh sửa",
    dirty: "Có thay đổi chưa lưu",
    saving: "Đang lưu vào tài khoản...",
    saved: "Đã lưu vào tài khoản",
    error: "Lỗi đồng bộ ghi chú",
  };

  // ====================================================
  // [08] GIAO DIỆN PDF READER
  // ====================================================

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Đọc tài liệu: ${title}`}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        padding: 12,
        background: "#181324bb",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 1550,
          height: "96dvh",
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          borderRadius: 12,
          background: "white",
        }}
      >
        {/* HEADER */}

        <header
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 10,
            justifyContent: "space-between",
            alignItems: "center",
            borderBottom: "1px solid #e7e1f1",
            padding: "10px 16px",
          }}
        >
          <div style={{ minWidth: 0 }}>
            <strong style={{ fontSize: 14 }}>
              {title}
            </strong>

            <div
              style={{
                fontSize: 12,
                color:
                  syncState === "error"
                    ? "#a32946"
                    : "#605779",
              }}
            >
              {statusLabel[syncState]}
            </div>
          </div>

          {/* DAY23 - NÚT LƯU VÀ ĐÓNG ĐỒNG BỘ CỠ CHỮ */}

          <div
            style={{
              display: "flex",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <button
              type="button"
              disabled={!ready || closing}
              onClick={() => void saveDraft()}
              style={{
                padding: "9px 14px",
                minHeight: 36,
                borderRadius: 8,
                border: "1px solid #ddd3ef",
                background: "#f6f2fd",
                color: "#62409c",
                fontFamily: "inherit",
                fontSize: 12,
                fontWeight: 650,
                lineHeight: 1.4,
                whiteSpace: "nowrap",
                cursor: "pointer",
              }}
            >
              Lưu ghi chú
            </button>

            <button
              type="button"
              disabled={
                closing ||
                (syncState === "loading" &&
                  !pdfError)
              }
              onClick={() =>
                void closeAndSave()
              }
              style={{
                padding: "9px 14px",
                minHeight: 36,
                borderRadius: 8,
                border: "none",
                background: "#7957bd",
                color: "#fff",
                fontFamily: "inherit",
                fontSize: 12,
                fontWeight: 650,
                lineHeight: 1.4,
                whiteSpace: "nowrap",
                cursor: "pointer",
              }}
            >
              {closing
                ? "Đang lưu..."
                : "Đóng & lưu"}
            </button>
          </div>
        </header>

        {/* THÔNG BÁO LỖI */}

        {syncError && (
          <div
            role="alert"
            style={{
              padding: "9px 16px",
              background: "#fff0f2",
              color: "#a32946",
              fontSize: 12,
            }}
          >
            <span>{syncError}</span>
            {ready && savedVersionRef.current !== editVersionRef.current && (
              <button
                type="button"
                disabled={closing}
                onClick={() => void closeWithoutSaving()}
                style={{
                  marginLeft: 12,
                  padding: "6px 10px",
                  border: "1px solid #e6b4bf",
                  borderRadius: 6,
                  background: "white",
                  color: "#a32946",
                  font: "inherit",
                  cursor: "pointer",
                }}
              >
                Đóng không lưu
              </button>
            )}
          </div>
        )}

        {/* PDF VIEWER */}

        <div
          style={{
            position: "relative",
            flex: 1,
            minHeight: 0,
            background: "#efedf3",
          }}
        >
          {pdfLoading && (
            <p style={{ padding: 20 }}>
              Đang tải PDF...
            </p>
          )}

          {pdfError && (
            <p
              role="alert"
              style={{
                padding: 20,
                color: "#a32946",
              }}
            >
              {pdfError}
            </p>
          )}

          {pdfUrl && (
            <Suspense
              fallback={
                <p style={{ padding: 20 }}>
                  Đang khởi tạo trình đọc...
                </p>
              }
            >
              <EmbedPDFViewer
                key={documentId}
                src={pdfUrl}
                locale="en"
                onReady={onViewerReady}
                theme={{
                  preference: "light",
                  accent: "#7957bd",
                }}
                style={{
                  width: "100%",
                  height: "100%",
                }}
              />
            </Suspense>
          )}

          {/* Chặn tương tác trong lúc khôi phục */}

          {pdfUrl && !ready && (
            <div
              role="status"
              style={{
                position: "absolute",
                inset: 0,
                background: "#ffffffce",
                display: "grid",
                placeItems: "center",
                padding: 20,
                textAlign: "center",
                color: "#514673",
                fontWeight: 600,
              }}
            >
              {syncState === "error"
                ? "Không thể khôi phục ghi chú. Hãy đóng và thử mở lại, tránh ghi đè dữ liệu cũ."
                : "Đang tải ghi chú cá nhân từ tài khoản..."}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
