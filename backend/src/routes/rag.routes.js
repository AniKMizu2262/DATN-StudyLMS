
const { Router } = require("express");
const multer = require("multer");
const { MAX_BYTES } = require("../services/ragAttachment.service");
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1, fields: 5, fieldSize: 4096, parts: 7 } }).single("attachment");
// Giới hạn một lượt PDF riêng đồng thời trên mỗi tiến trình để tránh quá tải.
let attachmentBusy = null;
const askWithOptionalFile = (req, res, next) => {
    if (!req.is("multipart/form-data")) return askRag(req, res);
    if (attachmentBusy) return res.status(429).json({ success: false, message: "AI đang đọc một PDF đính kèm khác. Vui lòng thử lại." });
    const slot = Symbol("attachment");
    attachmentBusy = slot;
    let parsingUpload = true;
    // Nếu client ngắt khi đang upload, giải phóng slot; không nhả slot
    // trong lúc parser/LLM còn đang chạy.
    const release = () => { if (attachmentBusy === slot) attachmentBusy = null; };
    const abortUpload = () => { if (parsingUpload) release(); };
    req.once("aborted", abortUpload);
    upload(req, res, async (error) => {
        parsingUpload = false;
        req.removeListener("aborted", abortUpload);
        try {
            if (req.aborted || res.destroyed) return;
            if (error) return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ success: false, message: error.code === "LIMIT_FILE_SIZE" ? "PDF đính kèm vượt quá 10 MB." : "Yêu cầu đính kèm không hợp lệ; chỉ chọn một PDF." });
            if (!req.file) return res.status(400).json({ success: false, message: "Chưa chọn PDF đính kèm." });
            await askRag(req, res);
        } catch (err) { next(err); }
        finally { release(); delete req.file; }
    });
};

const {
    askRag
} = require("../controllers/rag.controller");

const {
    getRagSource
} = require("../controllers/ragSource.controller");

const { listRagDocuments } = require("../controllers/ragDocuments.controller");

// ======================================================
// KDOCUMENT - ROUTES RAG
// JWT + HỎI ĐÁP + NGUỒN TRÍCH DẪN
// ======================================================

const createRagRouter = (verifyAccessToken) => {

    // [01] Kiểm tra middleware JWT
    if (typeof verifyAccessToken !== "function") {
        throw new Error(
            "Middleware xác thực JWT không hợp lệ"
        );
    }

    const router = Router();

    // Danh sách học liệu theo lớp/thư viện cho STUDENT và TEACHER.
    router.get("/documents", verifyAccessToken, listRagDocuments);

    // [02] Hỏi đáp theo tài liệu
    router.post(
        "/ask",
        verifyAccessToken,
        askWithOptionalFile
    );

    // [03] Xem nội dung chunk gốc của nguồn trích dẫn
    router.get(
        "/sources/:documentId/:chunkId",
        verifyAccessToken,
        getRagSource
    );

    return router;
};

module.exports = createRagRouter;
