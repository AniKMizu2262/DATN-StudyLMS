"use strict";

// PDF riêng của lượt hỏi: không ghi file, không lập chỉ mục thư viện.
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PAGES = 100;
const MAX_TEXT = 300000;
const CONTEXT_CHARS = 12000;
const SLICE = 1200;
const STEP = 1000;

const invalid = (message) => Object.assign(new Error(message), { statusCode: 400 });
const words = (text) => String(text).normalize("NFC").toLocaleLowerCase("vi")
    .match(/[\p{L}\p{N}_]+/gu) || [];
const STOP = new Set("của và là có cho một các những trong với về này đó tôi bạn được gì như hãy giúp the a an of to in is and for what how this that document tài liệu".split(" "));

function selectAttachmentSources(pages, question, name) {
    const total = pages.reduce((sum, p) => sum + p.text.length, 0);
    if (total < 20) throw invalid("Không đọc được văn bản PDF. File scan cần OCR trước.");
    if (total > MAX_TEXT) throw invalid("PDF đính kèm có quá nhiều văn bản. Hãy tách file thành phần nhỏ hơn.");
    const query = new Set(words(question).filter(w => !STOP.has(w)));
    const parts = [];
    for (const page of pages) {
        for (let start = 0; start < page.text.length; start += STEP) {
            const text = page.text.slice(start, start + SLICE).trim();
            if (!text) continue;
            const terms = new Set(words(text));
            let score = 0;
            for (const term of query) if (terms.has(term)) score++;
            parts.push({ page_number: page.pageNumber, text, score, order: parts.length });
            if (start + SLICE >= page.text.length) break;
        }
    }
    // File ngắn: giữ toàn bộ. File dài: lấy đoạn khớp từ khóa và giới hạn context.
    const allChars = parts.reduce((sum, part) => sum + part.text.length, 0);
    let selected = parts;
    if (allChars > CONTEXT_CHARS) {
        const ranked = [...parts].sort((a,b) => b.score-a.score || a.order-b.order);
        selected = []; let used = 0;
        for (const part of ranked) {
            if (used + part.text.length > CONTEXT_CHARS || selected.length >= 10) continue;
            selected.push(part); used += part.text.length;
        }
        selected.sort((a,b) => a.order-b.order);
    }
    // Giới hạn cả overhead nguồn cho PDF nhiều trang rất ngắn.
    if (selected.length > 24) selected = [...selected].sort((a,b)=>b.score-a.score || a.order-b.order).slice(0,24).sort((a,b)=>a.order-b.order);
    return { sources: selected.map(({page_number,text}) => ({ source_type: "attachment", file_name: name, page_number, excerpt: text })), partial: selected.length < parts.length };
}

async function readAttachment(file, question) {
    if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length < 5 || file.buffer.length > MAX_BYTES ||
        !/\.pdf$/i.test(file.originalname || "") || file.buffer.subarray(0,5).toString() !== "%PDF-") {
        throw invalid("Tệp đính kèm phải là PDF hợp lệ, tối đa 10 MB.");
    }
    const name = String(file.originalname).replace(/[\x00-\x1f\x7f]/g, "").split(/[\\/]/).pop().slice(0,255);
    const { PDFParse } = require("pdf-parse");
    const parser = new PDFParse({ data: new Uint8Array(file.buffer) });
    try {
        const info = await parser.getInfo();
        if (!Number.isSafeInteger(info.total) || info.total < 1 || info.total > MAX_PAGES) {
            throw invalid("PDF đính kèm phải có từ 1 đến 100 trang.");
        }
        const result = await parser.getText({ lineEnforce: true, cellSeparator: "\t", cellThreshold: 7, pageJoiner: "\n" });
        const pages = result.pages.map(p => ({ pageNumber: p.num, text: String(p.text || "").trim() }));
        return selectAttachmentSources(pages, question, name);
    } catch (error) {
        if (error.statusCode === 400) throw error;
        throw invalid("Không thể đọc PDF đính kèm. Kiểm tra file hỏng, mật khẩu hoặc định dạng.");
    } finally {
        await parser.destroy();
    }
}

function mergeAttachmentContext(rag, attachment) {
    const base = rag.citations || [];
    const extra = attachment.sources.map((source, index) => ({ ...source, source_number: base.length + index + 1 }));
    const context = extra.map(source => [
        `[NGUỒN ${source.source_number}]`, "Loại: PDF riêng đính kèm (không phải học liệu thư viện)",
        `Tên file: ${JSON.stringify(source.file_name)}`, `Trang: ${source.page_number}`, "Nội dung:", source.excerpt,
        `[KẾT THÚC NGUỒN ${source.source_number}]`
    ].join("\n")).join("\n\n");
    return { ...rag, hasContext: base.length + extra.length > 0, citations: [...base, ...extra], totalSources: base.length + extra.length,
        context: [rag.context, context].filter(Boolean).join("\n\n") };
}
module.exports = { readAttachment, selectAttachmentSources, mergeAttachmentContext, MAX_BYTES };
