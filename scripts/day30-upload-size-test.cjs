"use strict";
const assert = require("node:assert/strict");
const { Readable } = require("node:stream");
const storage = require("../backend/src/config/boundedUploadStorage")(8);
function add(req, parts) {
  return new Promise((resolve, reject) => storage._handleFile(req, { stream: Readable.from(parts.map(x => Buffer.from(x))) }, (err, data) => err ? reject(err) : resolve(data)));
}
(async () => {
  const req = {};
  const first = await add(req, ["abc", "d"]);
  assert.equal(first.buffer.toString(), "abcd");
  const second = await add(req, ["efgh"]);
  assert.equal(second.size, 4);
  await assert.rejects(add(req, ["i"]), { code: "LIMIT_TOTAL_SIZE" });
  await assert.rejects(add({}, ["123456789"]), { code: "LIMIT_TOTAL_SIZE" });
  assert.equal((await add({}, ["12345678"])).size, 8);
  await new Promise(resolve => storage._removeFile(req, first, resolve));
  assert.equal(first.buffer, undefined);
  console.log("PASS: bounded upload storage (aggregate limit, exact boundary, independent requests, cleanup)");
})().catch(error => { console.error(error); process.exitCode = 1; });
