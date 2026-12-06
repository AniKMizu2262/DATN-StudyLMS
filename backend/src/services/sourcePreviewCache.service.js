"use strict";

const fs = require("fs/promises");
const path = require("path");
const { randomUUID } = require("crypto");

const CACHE_DIR = path.resolve(__dirname, "../../storage/rag-previews");

function textCachePath(fileKey) {
    if (typeof fileKey !== "string" || !/^[a-zA-Z0-9_-]+\.pdf$/i.test(fileKey)) {
        throw new Error("Tên file cache không hợp lệ");
    }
    // Không ghi đè bản Markdown Docling đã có (.json).
    return path.join(CACHE_DIR, fileKey.replace(/\.pdf$/i, ".text.json"));
}

// Tái sử dụng văn bản theo trang đã trích xuất để tạo chunk.
// Cache chỉ phục vụ giao diện, không thay đổi dữ liệu RAG.
async function ensureSourcePreviewCache(documentId, fileKey, pages) {
    if (!Number.isSafeInteger(documentId) || documentId <= 0 || !Array.isArray(pages) || !pages.length) {
        throw new Error("Dữ liệu cache nguồn không hợp lệ");
    }
    const target = textCachePath(fileKey);
    const seen = new Set();
    const records = pages.map(({ pageNumber, text }) => {
        if (!Number.isSafeInteger(pageNumber) || pageNumber <= 0 || seen.has(pageNumber) || typeof text !== "string") {
            throw new Error("Dữ liệu trang cache không hợp lệ");
        }
        seen.add(pageNumber);
        return { page_number: pageNumber, text };
    });
    const started = Date.now();
    await fs.mkdir(CACHE_DIR, { recursive: true });
    const temp = `${target}.${randomUUID()}.tmp`;
    try {
        await fs.writeFile(temp, JSON.stringify({ version: 1, document_id: documentId, pages: records }), { encoding: "utf8", flag: "wx" });
        await fs.rename(temp, target);
    } finally {
        await fs.unlink(temp).catch(() => {});
    }
    console.log(`[SOURCE PREVIEW] [FAST] #${documentId}: ${records.length} trang; ${Date.now() - started} ms; không chạy Docling.`);
}

async function getCachedPageText(fileKey, pageNumber, documentId) {
    if (!Number.isSafeInteger(pageNumber) || pageNumber <= 0) return null;
    try {
        const cached = JSON.parse(await fs.readFile(textCachePath(fileKey), "utf8"));
        if (cached.version !== 1 || cached.document_id !== documentId || !Array.isArray(cached.pages)) return null;
        const page = cached.pages.find(item => item.page_number === pageNumber);
        return typeof page?.text === "string" && page.text.trim() ? page.text : null;
    } catch (error) {
        if (error.code !== "ENOENT") console.warn("[SOURCE PREVIEW] Không đọc được cache văn bản:", error.message);
        return null;
    }
}

module.exports = { ensureSourcePreviewCache, getCachedPageText };
