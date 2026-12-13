
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { apiRequest, apiUrl } from "../services/api";
import "./SourcePreview.css";

// ======================================================
// KDOCUMENT | DAY20 - SOURCE PREVIEW
//
// Giao diện mới:
// - Chỉ hiển thị một chế độ nội dung tài liệu.
// - Ưu tiên Markdown được trích xuất bởi Docling.
// - Không hiển thị tab Nguyên văn / Dễ đọc.
// - Giữ nguyên chunk, trang và nguồn trích dẫn.
// - Mở PDF gốc qua API có JWT.
// - Hủy request và giải phóng Blob URL.
//
// Lưu ý:
// Docling cung cấp văn bản được trình bày lại.
// Khi readable_scope = "page", nội dung là toàn trang,
// không phải chỉ riêng chunk được AI sử dụng.
// ======================================================

// ======================================================
// [01] KIỂU DỮ LIỆU
// ======================================================

interface Citation {
  source_number: number;
  document_id: number;
  chunk_id: number;
  page_number: number | null;
  class_id?: number | null;
  access_scope?: "PUBLIC" | "CLASS";
}

interface SourceData {
  document_id: number;
  chunk_id: number;
  page_number: number | null;

  // Chunk gốc lưu trong MySQL.
  content: string;

  // Markdown trích xuất từ Docling.
  readable_markdown?: string | null;
  readable_text?: string | null;

  // Phạm vi của Markdown.
  readable_scope?: "page" | "chunk" | null;
}

interface SourceResponse {
  success: boolean;
  message?: string;
  data?: SourceData;
}

interface SourcePreviewProps {
  citation: Citation;
  documentTitle?: string;
  token: string;
  onAskSource?: () => void;
  askDisabled?: boolean;
}

// ======================================================
// [02] DỮ LIỆU DỰ PHÒNG
// ======================================================

// Chỉ sử dụng khi tài liệu chưa có cache Docling.
// Không tự thêm bullet hoặc thay đổi nội dung nguồn.

function formatLegacyContent(content: string): string {
  return content
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]{2,}/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ======================================================
// [03] RENDER MARKDOWN
// ======================================================

// Renderer tối giản cho nguồn Docling:
// - Heading
// - Paragraph
// - Danh sách có thứ tự
// - Danh sách không thứ tự
// - Danh sách lồng nhau
// - Bold
// - Inline code
// - Code block
//
// Không sử dụng dangerouslySetInnerHTML.

interface MdListItem {
  text: string;
  indent: number;
  ordered: boolean;
  children: MdListItem[];
}

const listPattern = /^(\s*)([-*+]|\d+[.)])\s+(.+)$/;

const headingPattern = /^(#{1,6})\s+(.+)$/;

// ======================================================
// [03.1] INLINE MARKDOWN
// ======================================================

function renderInline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
    .filter(Boolean)
    .map((part, index) => {
      if (
        part.startsWith("**") &&
        part.endsWith("**")
      ) {
        return (
          <strong key={index}>
            {part.slice(2, -2)}
          </strong>
        );
      }

      if (
        part.startsWith("`") &&
        part.endsWith("`")
      ) {
        return (
          <code key={index}>
            {part.slice(1, -1)}
          </code>
        );
      }

      return part;
    });
}

// ======================================================
// [03.2] TẠO CÂY DANH SÁCH
// ======================================================

function buildListTree(
  items: MdListItem[]
): MdListItem[] {
  const roots: MdListItem[] = [];

  const stack: Array<{
    indent: number;
    children: MdListItem[];
  }> = [
    {
      indent: -1,
      children: roots,
    },
  ];

  for (const item of items) {
    while (
      stack.length > 1 &&
      stack[stack.length - 1].indent >= item.indent
    ) {
      stack.pop();
    }

    stack[stack.length - 1].children.push(item);

    stack.push({
      indent: item.indent,
      children: item.children,
    });
  }

  return roots;
}

// ======================================================
// [03.3] HIỂN THỊ DANH SÁCH
// ======================================================

function renderList(
  items: MdListItem[],
  prefix: string
): ReactNode[] {
  const groups: Array<{
    ordered: boolean;
    items: MdListItem[];
  }> = [];

  for (const item of items) {
    const last = groups[groups.length - 1];

    if (
      !last ||
      last.ordered !== item.ordered
    ) {
      groups.push({
        ordered: item.ordered,
        items: [item],
      });
    } else {
      last.items.push(item);
    }
  }

  return groups.map((group, groupIndex) => {
    const children = group.items.map(
      (item, index) => (
        <li key={`${prefix}-${groupIndex}-${index}`}>
          {renderInline(item.text)}

          {item.children.length > 0 &&
            renderList(
              item.children,
              `${prefix}-${groupIndex}-${index}`
            )}
        </li>
      )
    );

    const key = `${prefix}-${groupIndex}`;

    if (group.ordered) {
      return (
        <ol
          key={key}
          className="kd-source-preview__md-list"
        >
          {children}
        </ol>
      );
    }

    return (
      <ul
        key={key}
        className="kd-source-preview__md-list"
      >
        {children}
      </ul>
    );
  });
}

// ======================================================
// [03.4] MARKDOWN BLOCK
// ======================================================

function renderMarkdown(
  markdown: string
): ReactNode[] {
  const lines = markdown
    .replace(/\r\n?/g, "\n")
    .split("\n");

  const result: ReactNode[] = [];

  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trimEnd();

    // [A] Dòng trống
    if (!line.trim()) {
      i++;
      continue;
    }

    // [B] Code block
    if (/^\s*```/.test(line)) {
      const start = i++;
      const codeLines: string[] = [];

      while (
        i < lines.length &&
        !/^\s*```/.test(lines[i])
      ) {
        codeLines.push(lines[i]);
        i++;
      }

      if (i < lines.length) {
        i++;
      }

      result.push(
        <pre
          key={`code-${start}`}
          className="kd-source-preview__md-code"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>
      );

      continue;
    }

    // [C] Heading
    const heading = line.match(headingPattern);

    if (heading) {
      const level = heading[1].length;

      result.push(
        <div
          key={`heading-${i}`}
          role="heading"
          aria-level={level}
          className={[
            "kd-source-preview__md-heading",
            `kd-source-preview__md-heading--${Math.min(
              level,
              3
            )}`,
          ].join(" ")}
        >
          {renderInline(heading[2])}
        </div>
      );

      i++;
      continue;
    }

    // [D] Danh sách
    if (listPattern.test(line)) {
      const start = i;
      const items: MdListItem[] = [];

      while (i < lines.length) {
        const current = lines[i].trimEnd();

        if (!current.trim()) {
          if (
            i + 1 < lines.length &&
            listPattern.test(lines[i + 1])
          ) {
            i++;
            continue;
          }

          break;
        }

        const match = current.match(listPattern);

        if (!match) {
          break;
        }

        items.push({
          text: match[3],
          indent: match[1]
            .replace(/\t/g, "    ")
            .length,
          ordered: /^\d/.test(match[2]),
          children: [],
        });

        i++;
      }

      result.push(
        <div
          key={`list-${start}`}
          className="kd-source-preview__md-list-block"
        >
          {renderList(
            buildListTree(items),
            `list-${start}`
          )}
        </div>
      );

      continue;
    }

    // [E] Paragraph
    const start = i;
    const paragraphs = [line.trim()];

    i++;

    while (i < lines.length) {
      const current = lines[i].trim();

      if (
        !current ||
        headingPattern.test(current) ||
        listPattern.test(lines[i]) ||
        /^```/.test(current)
      ) {
        break;
      }

      paragraphs.push(current);
      i++;
    }

    result.push(
      <p
        key={`paragraph-${start}`}
        className="kd-source-preview__md-paragraph"
      >
        {renderInline(paragraphs.join(" "))}
      </p>
    );
  }

  return result;
}

// ======================================================
// [04] SOURCE PREVIEW COMPONENT
// ======================================================

export default function SourcePreview({
  documentTitle,
  citation,
  token,
  onAskSource,
  askDisabled = false,
}: SourcePreviewProps) {
  // ====================================================
  // [04.1] STATE NGUỒN
  // ====================================================

  const [isOpen, setIsOpen] = useState(false);

  const [isLoading, setIsLoading] = useState(false);

  const [source, setSource] =
    useState<SourceData | null>(null);

  const [error, setError] = useState("");

  // ====================================================
  // [04.2] STATE PDF
  // ====================================================

  const [isPdfOpen, setIsPdfOpen] =
    useState(false);

  const [isPdfLoading, setIsPdfLoading] =
    useState(false);

  const [pdfUrl, setPdfUrl] =
    useState<string | null>(null);

  const [pdfError, setPdfError] = useState("");

  const pdfRequestRef =
    useRef<AbortController | null>(null);

  // ====================================================
  // [05] TRANG PDF THAM CHIẾU
  // ====================================================

  const pageCandidate =
    source?.page_number ?? citation.page_number;

  const targetPage =
    pageCandidate != null &&
    Number.isSafeInteger(pageCandidate) &&
    pageCandidate > 0
      ? pageCandidate
      : 1;

  // ====================================================
  // [06] GIẢI PHÓNG TÀI NGUYÊN
  // ====================================================

  useEffect(() => {
    return () => {
      pdfRequestRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (pdfUrl) {
        URL.revokeObjectURL(pdfUrl);
      }
    };
  }, [pdfUrl]);

  // ====================================================
  // [07] MỞ / ĐÓNG NGUỒN
  // ====================================================

  const handleToggle = async () => {
    if (isLoading) return;

    // Đóng nguồn
    if (isOpen) {
      pdfRequestRef.current?.abort();
      pdfRequestRef.current = null;

      setIsPdfLoading(false);
      setIsPdfOpen(false);
      setPdfUrl(null);
      setPdfError("");
      setIsOpen(false);

      return;
    }

    // Mở nguồn
    setIsOpen(true);

    if (source) return;

    setIsLoading(true);
    setError("");

    try {
      const scopeQuery = citation.access_scope === "CLASS" && citation.class_id
        ? `?class_id=${encodeURIComponent(String(citation.class_id))}`
        : citation.access_scope === "PUBLIC"
          ? "?scope=public"
          : "";
      const response =
        await apiRequest<SourceResponse>(
          `/rag/sources/${citation.document_id}/${citation.chunk_id}${scopeQuery}`,
          {
            method: "GET",
            token,
          }
        );

      if (
        !response.success ||
        !response.data
      ) {
        throw new Error(
          response.message ||
            "Không thể tải nội dung nguồn."
        );
      }

      if (
        typeof response.data.content !== "string"
      ) {
        throw new Error(
          "Dữ liệu nguồn trả về không hợp lệ."
        );
      }

      setSource(response.data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải nội dung nguồn."
      );
    } finally {
      setIsLoading(false);
    }
  };

  // ====================================================
  // [08] MỞ / ĐÓNG PDF GỐC
  // ====================================================

  const handlePdfToggle = async () => {
    if (isPdfLoading) return;

    // Đóng PDF
    if (isPdfOpen) {
      setIsPdfOpen(false);
      setPdfUrl(null);
      setPdfError("");
      return;
    }

    if (!source) return;

    const controller = new AbortController();

    pdfRequestRef.current = controller;

    setIsPdfLoading(true);
    setPdfError("");

    try {
      // API tải PDF được bảo vệ bằng JWT.
      const response = await fetch(
        apiUrl(`/documents/${citation.document_id}/download`),
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: "no-store",
          signal: controller.signal,
        }
      );

      if (!response.ok) {
        let message =
          `Không thể mở PDF (HTTP ${response.status}).`;

        try {
          const body =
            (await response.json()) as {
              message?: string;
              error?: string;
            };

          message =
            body.message ||
            body.error ||
            message;
        } catch {
          // Phản hồi lỗi có thể không phải JSON.
        }

        throw new Error(message);
      }

      // Kiểm tra dữ liệu tải về.
      const blob = await response.blob();

      if (blob.size === 0) {
        throw new Error(
          "File PDF trả về không có nội dung."
        );
      }

      if (
        blob.type &&
        !blob.type.includes("pdf") &&
        blob.type !== "application/octet-stream"
      ) {
        throw new Error(
          "Backend không trả về định dạng PDF."
        );
      }

      if (controller.signal.aborted) {
        return;
      }

      // Tạo Blob URL.
      const objectUrl =
        URL.createObjectURL(blob);

      if (controller.signal.aborted) {
        URL.revokeObjectURL(objectUrl);
        return;
      }

      setPdfUrl(objectUrl);
      setIsPdfOpen(true);
    } catch (err) {
      if (controller.signal.aborted) {
        return;
      }

      setPdfError(
        err instanceof Error
          ? err.message
          : "Không thể tải file PDF."
      );
    } finally {
      if (pdfRequestRef.current === controller) {
        pdfRequestRef.current = null;
        setIsPdfLoading(false);
      }
    }
  };

  // ====================================================
  // [09] CHỌN NỘI DUNG HIỂN THỊ
  // ====================================================

  const hasMarkdown =
    typeof source?.readable_markdown === "string" &&
    source.readable_markdown.trim().length > 0;

  const hasPageText =
    typeof source?.readable_text === "string" &&
    source.readable_text.trim().length > 0;

  // Ưu tiên Markdown Docling cũ, sau đó văn bản toàn trang.
  // Nếu chưa có cache thì hiển thị chunk gốc.
  const displayedContent = source
    ? hasMarkdown
      ? source.readable_markdown ?? ""
      : hasPageText
        ? source.readable_text ?? ""
        : formatLegacyContent(source.content)
    : "";

  const isFullPage =
    (hasMarkdown || hasPageText) &&
    source?.readable_scope === "page";

  const pdfPageUrl = pdfUrl
    ? `${pdfUrl}#page=${targetPage}`
    : null;

  // ====================================================
  // [10] GIAO DIỆN
  // ====================================================

  return (
    <div className="kd-source-preview">
      {/* ============================================== */}
      {/* [10.1] NÚT MỞ / ĐÓNG NGUỒN */}
      {/* ============================================== */}

      <button
        type="button"
        className="kd-source-preview__trigger"
        onClick={() => void handleToggle()}
        disabled={isLoading}
        aria-expanded={isOpen}
      >
        <span className="kd-source-preview__label">
          [NGUỒN {citation.source_number}]
        </span>

        <span className="kd-source-preview__meta">
          {documentTitle || `Tài liệu ${citation.document_id}`}

          {citation.page_number != null
            ? ` · Trang ${citation.page_number}`
            : ""}
        </span>

        <span className="kd-source-preview__action">
          {isLoading
            ? "Đang tải..."
            : isOpen
              ? "Thu gọn ▲"
              : "Xem nguồn ▼"}
        </span>
      </button>

      {/* ============================================== */}
      {/* [10.2] NỘI DUNG NGUỒN */}
      {/* ============================================== */}

      {isOpen && (
        <div className="kd-source-preview__body">
          {isLoading && (
            <p className="kd-source-preview__loading">
              Đang tải nội dung tài liệu...
            </p>
          )}

          {error && (
            <p
              className="kd-source-preview__error"
              role="alert"
            >
              {error}
            </p>
          )}

          {source && (
            <>
              {/* ====================================== */}
              {/* [10.3] HEADER */}
              {/* ====================================== */}

              <div className="kd-source-preview__heading">
                <div className="kd-source-preview__heading-info">
                  <span className="kd-source-preview__heading-title">
                    Nội dung tài liệu tham khảo
                  </span>

                  <span className="kd-source-preview__heading-subtitle">
                    Trang {targetPage}
                  </span>
                </div>

                <span className="kd-source-preview__chunk-badge">
                  Chunk #{source.chunk_id}
                </span>
              </div>

              {/* ====================================== */}
              {/* [10.4] THÔNG TIN HIỂN THỊ */}
              {/* ====================================== */}

              <div className="kd-source-preview__view-switch">
                <span className="kd-source-preview__view-hint">
                  {hasMarkdown || hasPageText
                    ? isFullPage
                      ? "Nội dung trích xuất · Toàn trang"
                      : "Nội dung trích xuất"
                    : "Nội dung văn bản dự phòng"}
                </span>
              </div>

              {/* ====================================== */}
              {/* [10.5] HIỂN THỊ NỘI DUNG */}
              {/* ====================================== */}

              <div className="kd-source-preview__content kd-source-preview__content--readable">
                {!displayedContent ? (
                  <span className="kd-source-preview__empty">
                    Tài liệu chưa có nội dung văn bản.
                  </span>
                ) : hasMarkdown ? (
                  <div className="kd-source-preview__markdown">
                    {renderMarkdown(displayedContent)}
                  </div>
                ) : (
                  displayedContent
                )}
              </div>

              {/* ====================================== */}
              {/* [10.6] GHI CHÚ NGUỒN */}
              {/* ====================================== */}

              <p className="kd-source-preview__note">
                {hasMarkdown || hasPageText
                  ? isFullPage
                    ? "Nội dung được trích xuất từ toàn trang PDF chứa nguồn tham khảo. Chunk trích dẫn có thể chỉ chiếm một phần của trang."
                    : "Nội dung đã được trích xuất và trình bày lại để dễ theo dõi."
                  : "Tài liệu chưa có cache toàn trang. Đang hiển thị đoạn nguồn gốc từ hệ thống."}
              </p>

              {/* ====================================== */}
              {/* [10.7] THANH CÔNG CỤ PDF */}
              {/* ====================================== */}

              <div className="kd-source-preview__toolbar">
                {onAskSource && (
                  <button type="button" className="kd-source-preview__ask-button"
                    onClick={onAskSource} disabled={askDisabled}>
                    Hỏi sâu về nguồn này
                  </button>
                )}
                <button
                  type="button"
                  className="kd-source-preview__pdf-button"
                  onClick={() =>
                    void handlePdfToggle()
                  }
                  disabled={isPdfLoading}
                  aria-expanded={isPdfOpen}
                >
                  {isPdfLoading
                    ? "Đang tải PDF..."
                    : isPdfOpen
                      ? "Đóng PDF ▲"
                      : `Mở PDF gốc tại trang ${targetPage} ↗`}
                </button>

                {isPdfOpen && pdfPageUrl && (
                  <a
                    className="kd-source-preview__pdf-link"
                    href={pdfPageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Xem trong tab mới ↗
                  </a>
                )}
              </div>

              {/* ====================================== */}
              {/* [10.8] THÔNG BÁO LỖI PDF */}
              {/* ====================================== */}

              {pdfError && (
                <p
                  className="kd-source-preview__error"
                  role="alert"
                >
                  {pdfError}
                </p>
              )}

              {/* ====================================== */}
              {/* [10.9] KHUNG XEM PDF */}
              {/* ====================================== */}

              {isPdfOpen && pdfPageUrl && (
                <div className="kd-source-preview__pdf-section">
                  <div className="kd-source-preview__pdf-header">
                    <span>
                      PDF gốc · Tài liệu{" "}
                      {citation.document_id}
                    </span>

                    <span>
                      Trang {targetPage}
                    </span>
                  </div>

                  <iframe
                    className="kd-source-preview__pdf-frame"
                    src={pdfPageUrl}
                    title={`PDF tài liệu ${citation.document_id}, trang ${targetPage}`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />

                  <p className="kd-source-preview__pdf-note">
                    Đây là file PDF gốc. Khả năng
                    chuyển đến đúng trang phụ thuộc
                    trình xem PDF của trình duyệt.
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
