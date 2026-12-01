
from pathlib import Path
import shutil

# ======================================================
# KDOCUMENT | DAY26 - AUTO RAG
#
# Tự sửa DocumentsPage.tsx:
# 1. Duyệt xong -> tự xử lý RAG.
# 2. Bỏ form chọn tài liệu xử lý riêng.
# 3. Giữ nút thử lại tại Thư viện.
# 4. Tạo bản sao lưu trước khi ghi.
#
# Chỉ sửa file khi tất cả đoạn cần tìm đều khớp.
# ======================================================

p = (
    Path(__file__).resolve().parent
    / "src"
    / "pages"
    / "DocumentsPage.tsx"
)

if not p.is_file():
    raise FileNotFoundError(
        f"Không tìm thấy DocumentsPage.tsx: {p}"
    )

s = p.read_text(encoding="utf8")

if "DAY26 - DUYỆT TỰ CHẠY RAG" in s:
    print("Auto RAG đã được áp dụng.")
    raise SystemExit(0)


# ======================================================
# [01] HÀM SỬA CODE AN TOÀN
# ======================================================

def exact(old, new, label):
    global s

    count = s.count(old)

    if count != 1:
        raise ValueError(
            f"Không tìm đúng đoạn {label}: {count}"
        )

    s = s.replace(old, new, 1)


def section(start, end, new, label):
    global s

    a = s.find(start)

    b = (
        s.find(end, a + len(start))
        if a >= 0
        else -1
    )

    if a < 0 or b < 0:
        raise ValueError(
            f"Không tìm thấy khối {label}"
        )

    s = s[:a] + new + s[b:]


# ======================================================
# [02] XÓA STATE CỦA FORM RAG THỦ CÔNG
# ======================================================

section(
    "  // ====================================================\n"
    "  // [06] STATE XỬ LÝ RAG",

    "  // ====================================================\n"
    "  // [07] STATE THƯ VIỆN TÀI LIỆU",

    "",
    "state RAG cũ",
)

exact(
    '        setSubjectId("");\n'
    '        setProcessSubjectId("");\n'
    '        setSelectedDocumentId("");',

    '        setSubjectId("");',

    "reset môn học",
)

exact(
    "  // /processable: đã duyệt, chờ RAG",

    "  // RAG tự chạy sau duyệt; thử lại ở Thư viện",

    "chú thích tải dữ liệu",
)


# ======================================================
# [03] KHÔNG CẦN LẤY DANH SÁCH PROCESSABLE RIÊNG
# ======================================================

exact(
    """        const [
          waiting,
          readyToProcess,
          library,
        ] = await Promise.all([
          endpoint("/documents/pending"),
          endpoint("/documents/processable"),
          endpoint("/documents/managed"),
        ]);""",

    """        const [waiting, library] = await Promise.all([
          endpoint("/documents/pending"),
          endpoint("/documents/managed"),
        ]);""",

    "API danh sách",
)

exact(
    """        setPending(waiting);
        setProcessable(readyToProcess);
        setManaged(library);""",

    """        setPending(waiting);
        setManaged(library);""",

    "state danh sách",
)

section(
    "  // ====================================================\n"
    "  // [11] LỌC TÀI LIỆU ĐỦ ĐIỀU KIỆN XỬ LÝ RAG",

    "  // ====================================================\n"
    "  // [12] LỌC THƯ VIỆN TÀI LIỆU",

    "",
    "lọc tài liệu RAG cũ",
)

exact(
    """      if (teacher) {
        setProcessSubjectId(subjectId);
      }

      setSelectedDocumentId("");

""",

    "",
    "state sau upload",
)


# ======================================================
# [04] THAY HÀM DUYỆT:
#      APPROVE -> TỰ GỌI RAG
# ======================================================

section(
    "  // ====================================================\n"
    "  // [14] DUYỆT TÀI LIỆU",

    "  // ====================================================\n"
    "  // [15] TỪ CHỐI TÀI LIỆU",

    """  // ====================================================
  // [14] DAY26 - DUYỆT TỰ CHẠY RAG
  //
  // Phê duyệt thành công -> tự xử lý RAG.
  // RAG thất bại không hủy kết quả phê duyệt.
  // ====================================================

  const approve = async (id: number) => {
    if (!validId(id) || busy) return;

    setBusyId(id);
    setError("");
    setNotice("");

    try {
      // [14.1] Duyệt tài liệu.
      const result = await apiRequest<ApiResponse>(
        `/documents/${id}/approve`,
        {
          method: "PATCH",
          token,
        }
      );

      if (!result.success) {
        throw new Error(
          result.message ||
            "Không duyệt được tài liệu."
        );
      }

      // [14.2] Cập nhật UI sau khi backend duyệt.
      setApprovedIds((ids) => [
        ...new Set([...ids, id]),
      ]);

      setPending((items) =>
        items.filter(
          (doc) => doc.document_id !== id
        )
      );

      setManaged((items) =>
        items.map((doc) =>
          doc.document_id === id
            ? {
                ...doc,
                review_status: "APPROVED",
                status: "PENDING",
              }
            : doc
        )
      );

      // [14.3] Đóng form từ chối.
      setRejectingId(null);
      setRejectionReason("");
      setIsCustomReason(false);
      setRejectionError("");

      setNotice(
        `Đã duyệt tài liệu #${id}. ` +
          "Đang tự xử lý RAG..."
      );

      refresh();

      // [14.4] TỰ GỌI RAG - KHÔNG BẤM THÊM.
      await runRag(id);

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Duyệt thất bại."
      );
    } finally {
      setBusyId(null);
    }
  };

""",

    "hàm approve",
)


# ======================================================
# [05] DỌN STATE RAG CŨ TRONG HÀM TỪ CHỐI
# ======================================================

exact(
    """      // Không cho xử lý RAG.
      setProcessable((current) =>
        current.filter(
          (doc) => doc.document_id !== id
        )
      );

      if (
        selectedDocumentId === String(id)
      ) {
        setSelectedDocumentId("");
      }

""",

    "",
    "state từ chối",
)


# ======================================================
# [06] THAY HÀM PROCESS:
#      DÙNG CHUNG CHO AUTO VÀ THỬ LẠI
# ======================================================

section(
    "  // ====================================================\n"
    "  // [16] XỬ LÝ RAG + DOCLING",

    "  // ====================================================\n"
    "  // [17] MỞ PDF BẰNG JWT",

    """  // ====================================================
  // [16] AUTO RAG VÀ XỬ LÝ LẠI
  // ====================================================

  const runRag = async (id: number) => {
    setBusyId(id);
    setError("");

    setNotice(
      `Tài liệu #${id} đã duyệt. ` +
        "Đang xử lý RAG..."
    );

    try {
      const result = await apiRequest<
        ApiResponse<ProcessResult>
      >(
        `/documents/${id}/process`,
        {
          method: "POST",
          token,
        }
      );

      if (
        !result.success ||
        result.data?.status !== "READY"
      ) {
        throw new Error(
          result.message || "RAG chưa hoàn tất."
        );
      }

      // [16.1] Xử lý thành công.
      setProcessedIds((ids) => [
        ...new Set([...ids, id]),
      ]);

      setManaged((items) =>
        items.map((doc) =>
          doc.document_id === id
            ? { ...doc, status: "READY" }
            : doc
        )
      );

      const preview =
        result.data?.preview_status === "READY"
          ? " Cache Docling đã sẵn sàng."
          : "";

      setNotice(
        `Tài liệu #${id}: READY, ` +
          `có thể hỏi AI.${preview}`
      );

      refresh();

    } catch (err) {
      // [16.2] RAG lỗi, tài liệu vẫn APPROVED.
      const reason =
        err instanceof Error
          ? err.message
          : "Lỗi xử lý RAG.";

      setError(
        `Tài liệu #${id} đã duyệt nhưng ` +
          `RAG chưa READY: ${reason}. ` +
          "Kiểm tra trạng thái trong Thư viện " +
          "rồi bấm Thử xử lý RAG."
      );

      refresh();

    } finally {
      setBusyId(null);
    }
  };

  // Dành cho tài liệu đã duyệt nhưng chưa READY.
  const process = async (id: number) => {
    if (!validId(id) || busy) return;

    await runRag(id);
  };

""",

    "hàm process",
)


# ======================================================
# [07] BỎ NÚT XỬ LÝ THỨ HAI SAU UPLOAD
# ======================================================

section(
    "              {approvedIds.includes(\n"
    "                lastUpload.document_id\n"
    "              ) &&\n"
    "                !processedIds.includes(",

    "              {processedIds.includes(\n"
    "                lastUpload.document_id\n"
    "              ) && (",

    "",
    "nút RAG sau upload",
)


# ======================================================
# [08] BỎ NÚT XỬ LÝ THỨ HAI TRONG CHỜ DUYỆT
# ======================================================

section(
    """                    {approved && (
                      <button
                        type="button"
                        className="kd-documents__primary" """.rstrip(),

    "                  </div>\n                </article>",

    "",
    "nút RAG tại chờ duyệt",
)


# ======================================================
# [09] ĐỔI TÊN NÚT THỬ LẠI TRONG THƯ VIỆN
# ======================================================

exact(
    """                        Xử lý RAG
                      </button>
                    )}
                </div>""",

    """                        {busyId === doc.document_id
                          ? "Đang xử lý RAG..."
                          : "Thử xử lý RAG"}
                      </button>
                    )}
                </div>""",

    "nút thử lại",
)

exact(
    """            Upload PDF, kiểm duyệt, xử lý RAG
            và xem lại thư viện tài liệu.""",

    """            Duyệt tài liệu để tự xử lý RAG;
            có thể thử lại từ Thư viện khi cần.""",

    "mô tả trang",
)


# ======================================================
# [10] BỎ TOÀN BỘ FORM CHỌN TÀI LIỆU RAG CUỐI TRANG
# ======================================================

a = s.find(
    "      {/* [23] CHỌN MÔN -> TÀI LIỆU -> RAG */}"
)

b = s.rfind(
    "      {/* ============================================== */}",
    0,
    a,
)

c = s.rfind("    </section>")

if a < 0 or b < 0 or c < a:
    raise ValueError(
        "Không tìm được form RAG cuối trang."
    )

s = (
    s[:b]
    + "      {/* DAY26: RAG tự chạy sau phê duyệt. */}\n"
    + s[c:]
)


# ======================================================
# [11] BACKUP VÀ GHI CODE
#
# Nếu bất kỳ bước nào phía trên thất bại,
# file gốc chưa bị thay đổi.
# ======================================================

backup = p.with_name(
    p.name + ".before-day26.bak"
)

if not backup.exists():
    shutil.copy2(p, backup)

p.write_text(s, encoding="utf8")

print("Đã sửa:", p)
print("Bản sao lưu:", backup)
print("Duyệt -> tự xử lý RAG.")
print("Tài liệu chưa READY -> thử lại trong Thư viện.")
