
import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiRequest } from "../services/api";

type Visibility = "PUBLIC" | "PRIVATE";
type DocumentType =
  | "LECTURE"
  | "REFERENCE"
  | "QUESTION_BANK"
  | "EXAM"
  | "OTHER";

type SourceType = "OFFICIAL" | "SUPPLEMENTARY";

interface DocumentDetail {
  document_id: number;
  subject_id: number | null;
  title: string;
  visibility: Visibility;
  document_type: DocumentType;
  source_type: SourceType;
}

interface ApiResponse<T = unknown> {
  success: boolean;
  message?: string;
  data?: T;
}

interface Props {
  token: string;
  documentId: number;
  disabled?: boolean;
  onSaved: () => void;
}

export default function DocumentMetadataEditor({
  token,
  documentId,
  disabled = false,
  onSaved,
}: Props) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [original, setOriginal] =
    useState<DocumentDetail | null>(null);

  const [draft, setDraft] =
    useState<DocumentDetail | null>(null);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const busy = disabled || loading || saving;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // Mở form và lấy metadata thật từ backend.
  const openEditor = async () => {
    if (busy) return;

    setLoading(true);
    setError("");
    setNotice("");

    try {
      const result = await apiRequest<
        ApiResponse<DocumentDetail>
      >(`/documents/${documentId}`, {
        method: "GET",
        token,
      });

      if (!result.success || !result.data) {
        throw new Error(
          result.message || "Không tải được thông tin tài liệu."
        );
      }

      const document = result.data;

      setOriginal({ ...document });
      setDraft({ ...document });
      setOpen(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Lỗi tải thông tin tài liệu."
      );
    } finally {
      setLoading(false);
    }
  };

  const cancelEditor = () => {
    if (busy) return;

    setOpen(false);
    setOriginal(null);
    setDraft(null);
    setError("");
    setNotice("");
  };

  // Chỉ gửi những trường có thay đổi.
  const saveEditor = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (!original || !draft || busy) return;

    const cleanTitle = draft.title.trim();

    if (!cleanTitle || cleanTitle.length > 255) {
      setError("Tên tài liệu phải từ 1 đến 255 ký tự.");
      return;
    }

    const changes: Partial<
      Pick<
        DocumentDetail,
        | "title"
        | "visibility"
        | "document_type"
        | "source_type"
      >
    > = {};

    if (cleanTitle !== original.title) {
      changes.title = cleanTitle;
    }

    if (draft.visibility !== original.visibility) {
      changes.visibility = draft.visibility;
    }

    if (draft.document_type !== original.document_type) {
      changes.document_type = draft.document_type;
    }

    if (draft.source_type !== original.source_type) {
      changes.source_type = draft.source_type;
    }

    if (Object.keys(changes).length === 0) {
      setNotice("Thông tin không có thay đổi.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const result = await apiRequest<ApiResponse>(
        `/documents/${documentId}`,
        {
          method: "PATCH",
          token,
          body: JSON.stringify(changes),
        }
      );

      if (!result.success) {
        throw new Error(
          result.message || "Không cập nhật được tài liệu."
        );
      }

      setOpen(false);
      setOriginal(null);
      setDraft(null);

      setNotice(
        "Đã cập nhật. Trạng thái kiểm duyệt được giữ nguyên."
      );

      // Tải lại thư viện, danh sách chờ duyệt và xử lý RAG.
      onSaved();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Cập nhật tài liệu thất bại."
      );
    } finally {
      setSaving(false);
    }
  };

  const fieldStyle = {
    display: "grid",
    gap: 6,
    fontSize: 13,
    fontWeight: 600,
  } as const;

  const inputStyle = {
    width: "100%",
    minWidth: 0,
    boxSizing: "border-box",
    padding: "10px 12px",
    border: "1px solid #d9e0ea",
    borderRadius: 9,
    background: "#fff",
    color: "#202938",
    font: "inherit",
  } as const;

  return (
    <div className="kd-teacher-docs__metadata">
      {!open && (
        <button
          type="button"
          className="kd-documents__secondary"
          disabled={busy}
          onClick={() => void openEditor()}
        >
          <span className="material-symbols-outlined">
            edit
          </span>

          {loading
            ? "Đang tải thông tin..."
            : "Chỉnh sửa"}
        </button>
      )}

      <dialog ref={dialogRef} className="kd-teacher-docs__editor" aria-label="Chỉnh sửa thông tin tài liệu"
        onCancel={(event) => { event.preventDefault(); cancelEditor(); }}>
      {open && draft && (
        <form
          onSubmit={(event) => void saveEditor(event)}
          style={{
            display: "grid",
            gap: 14,
            padding: 24,
            background: "#fff",
            boxSizing: "border-box",
          }}
        >
          <div className="kd-teacher-docs__editor-heading">
            <div><strong style={{ fontSize: 18 }}>
              Chỉnh sửa tài liệu #{documentId}
            </strong>

            <p
              style={{
                margin: "6px 0 0",
                fontSize: 12,
                lineHeight: 1.6,
                color: "#526078",
              }}
            >
              Khi lưu thay đổi, trạng thái kiểm duyệt được giữ nguyên.
            </p></div>
            <button type="button" className="kd-documents__secondary" aria-label="Đóng" disabled={busy} onClick={cancelEditor}><span className="material-symbols-outlined">close</span></button>
          </div>

          <label style={fieldStyle}>
            Tên tài liệu *
            <input
              style={inputStyle}
              value={draft.title}
              maxLength={255}
              required
              disabled={busy}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  title: event.target.value,
                })
              }
            />
          </label>

          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                "repeat(auto-fit, minmax(180px, 1fr))",
              gap: 12,
            }}
          >
            <label style={fieldStyle}>
              Quyền xem
              <select
                style={inputStyle}
                value={draft.visibility}
                disabled={busy}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    visibility: event.target
                      .value as Visibility,
                  })
                }
              >
                <option value="PUBLIC">
                  Công khai toàn hệ thống
                </option>
                <option value="PRIVATE" disabled={draft.subject_id == null}>
                  Chỉ truy cập khi được chia sẻ vào lớp
                </option>
              </select>
            </label>

            <label style={fieldStyle}>
              Loại tài liệu
              <select
                style={inputStyle}
                value={draft.document_type}
                disabled={busy}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    document_type: event.target
                      .value as DocumentType,
                  })
                }
              >
                <option value="LECTURE">
                  Bài giảng
                </option>
                <option value="REFERENCE">
                  Tài liệu tham khảo
                </option>
                <option value="QUESTION_BANK">
                  Ngân hàng câu hỏi
                </option>
                <option value="EXAM">
                  Đề thi / kiểm tra
                </option>
                <option value="OTHER">
                  Khác
                </option>
              </select>
            </label>

            <label style={fieldStyle}>
              Nguồn tài liệu
              <select
                style={inputStyle}
                value={draft.source_type}
                disabled={busy}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    source_type: event.target
                      .value as SourceType,
                  })
                }
              >
                <option value="OFFICIAL">
                  Học liệu chính thức
                </option>
                <option value="SUPPLEMENTARY">
                  Học liệu bổ sung
                </option>
              </select>
            </label>
          </div>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "flex-end",
              gap: 10,
            }}
          >
            <button
              type="button"
              className="kd-documents__secondary"
              disabled={busy}
              onClick={cancelEditor}
            >
              Hủy
            </button>

            <button
              type="submit"
              className="kd-documents__primary"
              disabled={busy}
            >
              {saving
                ? "Đang lưu..."
                : "Lưu thay đổi"}
            </button>
          </div>
          {error && <p className="kd-documents__error" role="alert">{error}</p>}
          {notice && <p className="kd-documents__notice" role="status">{notice}</p>}
        </form>
      )}
      </dialog>

      {!open && error && (
        <p className="kd-documents__error" role="alert">
          {error}
        </p>
      )}

      {!open && notice && <span className="kd-teacher-docs__sr-only" role="status">{notice}</span>}
    </div>
  );
}
