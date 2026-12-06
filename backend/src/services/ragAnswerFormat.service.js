"use strict";

// Markdown renderer không có LaTeX plugin. Chỉ chuẩn hóa biểu thức đơn giản;
// giữ nguyên code, tiền tệ, biểu thức LaTeX phức tạp và dấu đô la đã escape.
function normalizeAnswerFormat(answer) {
    if (typeof answer !== "string") return answer;
    const protectedCode = /(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n\1[^\S\n]*(?=\n|$)|$)|(`+)[^\n]*?\2/g;
    const format = text => text.replace(
        /(?<![\\$])\$([^$\r\n]+)\$(?!\$)/g,
        (original, inner, offset, whole) => {
            const value = inner.trim();
            // Không đụng chuỗi chứa chữ tự nhiên hoặc markup/LaTeX.
            if (!value || !/^[A-Za-z0-9_ .,+*/=<>!%()\-^]+$/.test(value)) return original;
            if (/[+*/=<>!\-^]$/.test(value) || /[\w$]/.test(whole[offset + original.length] || "")) return original;
            if (/^\d+(?:[.,]\d+)?$/.test(value)) {
                // Ví dụ $5$ được dùng làm delimiter; giữ nếu sát ký tự tiền tệ/từ.
                const after = whole[offset + original.length] || "";
                const before = whole[offset - 1] || "";
                return /[\w$]/.test(before) || /[\w$]/.test(after) ? original : value;
            }
            if (!/[=+*/<>!%^\-]/.test(value) || !/\d|[=]/.test(value)) return original;
            if (/[A-Za-z]/.test(value)) return `\`${value}\``;
            // Dùng code inline để giữ ký tự * không bị hiểu là Markdown nhấn mạnh.
            return /[*^<>_]/.test(value) ? `\`${value}\`` : value;
        }
    );
    let result = "";
    let end = 0;
    for (const match of answer.matchAll(protectedCode)) {
        result += format(answer.slice(end, match.index)) + match[0];
        end = match.index + match[0].length;
    }
    return result + format(answer.slice(end));
}

module.exports = { normalizeAnswerFormat };
