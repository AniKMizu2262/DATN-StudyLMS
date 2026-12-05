import { useState } from "react";
import { createPortal } from "react-dom";
import PdfAnnotationReader from "./PdfAnnotationReader";

interface SubjectPdfOpenButtonProps {
  token: string;
  documentId: number;
  title: string;
}

// Tái sử dụng trình đọc PDF và ghi chú cá nhân của Kdocument.
export default function SubjectPdfOpenButton({ token, documentId, title }: SubjectPdfOpenButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={(event) => { event.stopPropagation(); setOpen(true); }}
        style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 8, padding: "6px 10px", border: "1px solid #ded5ed", borderRadius: 7, background: "#f5f1fc", color: "#6845a8", font: "inherit", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
      >
        Mở PDF &amp; ghi chú
      </button>
      {open && createPortal(
        <div onClick={(event) => event.stopPropagation()}>
          <PdfAnnotationReader
            key={documentId}
            token={token}
            documentId={documentId}
            title={title}
            onClose={() => setOpen(false)}
          />
        </div>,
        document.body
      )}
    </>
  );
}
