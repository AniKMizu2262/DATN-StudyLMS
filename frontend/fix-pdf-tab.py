
from pathlib import Path
from shutil import copy2

# ======================================================
# KDOCUMENT | DAY26 - FIX PDF TAB TỰ ĐÓNG
#
# - Giữ nguyên Auto RAG.
# - Không thay đổi upload/duyệt tài liệu.
# - Không tự đóng tab PDF khi tải thất bại.
# - Hiển thị lỗi API trong tab PDF.
# - Backup file cũ trước khi ghi.
# ======================================================

p = Path("src/pages/DocumentsPage.tsx")

if not p.is_file():
    raise SystemExit(
        f"Không tìm thấy: {p.resolve()}"
    )

s = p.read_text(encoding="utf-8")

if "DAY26 - PDF TAB STAYS OPEN" in s:
    raise SystemExit(
        "Đã áp dụng bản sửa PDF này rồi."
    )

# ======================================================
# [01] ĐOẠN CODE CŨ
# ======================================================

old = '''    } catch (err) {
      if (tab && !tab.closed) {
        tab.close();
      }

      setError(
        err instanceof Error
          ? err.message
          : "Không mở được PDF."
      );
    } finally {
      setOpeningPdfId(null);
    }
  };'''

# ======================================================
# [02] ĐOẠN CODE MỚI
# ======================================================

new = '''    } catch (err) {
      // DAY26 - PDF TAB STAYS OPEN
      // Không tự đóng tab khi API tải PDF thất bại.

      const message =
        err instanceof Error
          ? err.message
          : "Không mở được PDF.";

      console.error(`[PDF #${id}]`, err);

      // Hiển thị lỗi ở trang Kdocument.
      setError(
        `Không mở được PDF #${id}: ${message}`
      );

      // Giữ tab mở để người dùng biết nguyên nhân.
      if (tab && !tab.closed) {
        try {
          tab.document.title =
            "Kdocument - Không mở được PDF";

          tab.document.body.style.fontFamily =
            "Arial, sans-serif";

          tab.document.body.style.padding =
            "24px";

          tab.document.body.style.lineHeight =
            "1.6";

          tab.document.body.style.color =
            "#332b42";

          tab.document.body.style.whiteSpace =
            "pre-wrap";

          tab.document.body.textContent =
            `Kdocument không tải được PDF #${id}.\\\\n\\\\n` +
            `${message}\\\\n\\\\n` +
            "Kiểm tra backend hoặc quyền truy cập " +
            "rồi thử lại.";

        } catch {
          // Nếu tab đổi URL, lỗi vẫn hiện
          // tại trang Kdocument.
        }
      }
    } finally {
      setOpeningPdfId(null);
    }
  };'''

# ======================================================
# [03] KIỂM TRA TRƯỚC KHI THAY
# ======================================================

count = s.count(old)

if count != 1:
    raise SystemExit(
        f"DỪNG: Tìm được {count} đoạn khớp. "
        "Không thay đổi file. "
        "Cần kiểm tra openPdf hiện tại."
    )

# ======================================================
# [04] SAO LƯU VÀ GHI CODE
# ======================================================

backup = p.with_name(
    "DocumentsPage.before-pdf-fix.bak"
)

if not backup.exists():
    copy2(p, backup)

s = s.replace(old, new, 1)

p.write_text(s, encoding="utf-8")

print("PASS - Đã sửa lỗi tab PDF tự đóng.")
print("Backup:", backup)
print("Auto RAG được giữ nguyên.")
print("Hãy chạy npm run build.")
