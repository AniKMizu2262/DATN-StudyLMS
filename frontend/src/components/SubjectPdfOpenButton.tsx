import "./SubjectPdfOpenButton.css";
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
        className="kd-subject-pdf-button" title="Mở PDF và ghi chú" aria-label="Mở PDF và ghi chú"
      >
        Mở PDF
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
