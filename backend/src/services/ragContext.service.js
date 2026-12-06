"use strict";

const pool = require("../config/database");

const {
    searchDocumentChunks
} = require("./vectorSearch.service");

// ======================================================
// KDOCUMENT | DAY20 - TẠO NGỮ CẢNH RAG VÀ TRÍCH DẪN
//
// Giữ nguyên cách truy xuất Day19:
// - Lấy tối đa 3 chunk từ vectorSearch.service.
// - Chỉ nhận chunk có score >= 0.35.
// - Giữ định dạng [NGUỒN n] mà prompt và bộ kiểm tra
//   trích dẫn của hệ thống đang sử dụng.
// ======================================================

const MIN_SCORE = 0.35;
const TOP_K = 3;

// ID từ MySQL có thể là number hoặc chuỗi số thập phân.
// Không chấp nhận ID rỗng, số âm, số thực hay số vượt
// giới hạn an toàn của JavaScript.
const toPositiveId = (value) => {
    if (typeof value === "number") {
        return Number.isSafeInteger(value) && value > 0
            ? value
            : null;
    }

    if (
        typeof value === "string" &&
        /^[1-9]\d*$/.test(value)
    ) {
        const id = Number(value);
        return Number.isSafeInteger(id) ? id : null;
    }

    return null;
};

// [01] Tạo ngữ cảnh cho một tài liệu cụ thể.
const buildRagContext = async (documentId, question, sourceChunkId = null) => {
    const validDocumentId = toPositiveId(documentId);

    // Controller đã kiểm tra đầu vào; service vẫn tự bảo vệ
    // để có thể được gọi an toàn từ các luồng khác.
    if (
        validDocumentId === null ||
        typeof question !== "string" ||
        !question.trim()
    ) {
        throw new Error(
            "Mã tài liệu hoặc câu hỏi RAG không hợp lệ"
        );
    }

    // Khi người dùng chọn nguồn, truy xuất đúng đoạn và tối đa 5 đoạn cùng trang.
    // Controller đã kiểm tra quyền tài liệu; vẫn giới hạn truy vấn theo tài liệu.
    const focused = sourceChunkId !== null;
    let results;
    if (focused) {
        const anchorId = toPositiveId(sourceChunkId);
        if (anchorId === null) throw new Error("Mã nguồn không hợp lệ");
        [results] = await pool.query(
            `SELECT c.chunk_id, c.document_id, c.page_number, c.text
             FROM rag_chunks anchor_chunk
             JOIN rag_chunks c ON c.document_id = anchor_chunk.document_id
                AND c.page_number = anchor_chunk.page_number
             JOIN documents d ON d.document_id = c.document_id
             WHERE anchor_chunk.document_id = ? AND anchor_chunk.chunk_id = ?
               AND d.deleted_at IS NULL AND d.status = 'READY'
               AND d.review_status = 'APPROVED'
             ORDER BY (c.chunk_id = anchor_chunk.chunk_id) DESC, c.chunk_index ASC
             LIMIT 6`,
            [validDocumentId, anchorId]
        );
        // Không tự chuyển sang tìm kiếm toàn tài liệu nếu nguồn đã bị xóa/reindex.
        if (!results.some(row => toPositiveId(row.chunk_id) === anchorId &&
            typeof row.text === "string" && row.text.trim())) {
            return { question, hasContext: false, totalSources: 0, context: "", citations: [] };
        }
    } else {
        results = await searchDocumentChunks(validDocumentId, question, TOP_K);
    }

    if (!Array.isArray(results)) {
        // Lỗi dữ liệu từ service khác với trường hợp tìm kiếm
        // hợp lệ nhưng không có chunk phù hợp.
        throw new Error(
            "Kết quả tìm kiếm vector không hợp lệ"
        );
    }

    // [03] Chỉ dùng các chunk hợp lệ và đúng tài liệu.
    //
    // Không cho điểm NaN/Infinity, văn bản rỗng hoặc
    // metadata thiếu lọt vào prompt/trích dẫn.
    const relevantChunks = results
        .filter((chunk) => {
            if (!chunk || typeof chunk !== "object") {
                return false;
            }

            const score = Number(chunk.score);

            return (
                toPositiveId(chunk.document_id) === validDocumentId &&
                toPositiveId(chunk.chunk_id) !== null &&
                toPositiveId(chunk.page_number) !== null &&
                typeof chunk.text === "string" &&
                chunk.text.trim().length > 0 &&
                (focused || (Number.isFinite(score) && score >= MIN_SCORE))
            );
        })
        .map((chunk) => ({
            ...chunk,
            document_id: validDocumentId,
            chunk_id: toPositiveId(chunk.chunk_id),
            page_number: toPositiveId(chunk.page_number),
            ...(focused ? {} : { score: Number(chunk.score) })
        }));

    // [04] Tạo trích dẫn từ chính các chunk đã lọc.
    //
    // Số nguồn liên tiếp 1, 2, 3.
    // Không đổi định dạng JSON mà frontend sử dụng.
    const citations = relevantChunks.map((chunk, index) => ({
        source_number: index + 1,
        document_id: chunk.document_id,
        chunk_id: chunk.chunk_id,
        page_number: chunk.page_number,
        ...(focused ? {} : { score: chunk.score })
    }));

    // [05] Ghép ngữ cảnh.
    //
    // Giữ nguyên text gốc của chunk để không làm mất
    // thông tin hoặc sai vị trí trích dẫn.
    const context = relevantChunks
        .map((chunk, index) => {
            return [
                `[NGUỒN ${index + 1}]`,
                `Mã tài liệu: ${chunk.document_id}`,
                `Mã chunk: ${chunk.chunk_id}`,
                `Trang: ${chunk.page_number}`,
                "Nội dung:",
                chunk.text,
                `[KẾT THÚC NGUỒN ${index + 1}]`
            ].join("\n");
        })
        .join("\n\n");

    // [06] Giữ nguyên contract với rag.controller.js.
    return {
        question,
        hasContext: relevantChunks.length > 0,
        totalSources: relevantChunks.length,
        context,
        citations
    };
};

module.exports = {
    buildRagContext
};