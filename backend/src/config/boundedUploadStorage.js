"use strict";

// Multer storage: limit the aggregate bytes retained across files in a request.
// Continue draining an oversized part, but do not accumulate additional bytes.
// Individual file limits and file-count limits are enforced by Multer.
function boundedUploadStorage(maxBytes) {
  const received = Symbol("receivedUploadBytes");
  return {
    _handleFile(req, file, cb) {
      let chunks = [];
      let length = 0;
      let exceeded = false;
      file.stream.on("data", chunk => {
        req[received] = (req[received] || 0) + chunk.length;
        if (req[received] > maxBytes) {
          exceeded = true;
          chunks = [];
          length = 0;
          return;
        }
        chunks.push(chunk);
        length += chunk.length;
      });
      file.stream.once("end", () => {
        if (exceeded) {
          const error = new Error("Tổng dung lượng tệp không quá 200 MB.");
          error.code = "LIMIT_TOTAL_SIZE";
          return cb(error);
        }
        const buffer = Buffer.concat(chunks, length);
        chunks = [];
        cb(null, { buffer, size: length });
      });
    },
    _removeFile(req, file, cb) {
      delete file.buffer;
      cb(null);
    },
  };
}
module.exports = boundedUploadStorage;
