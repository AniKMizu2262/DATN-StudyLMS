"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");

const dbPath = require.resolve("../backend/src/config/database");
const pool = { query: async () => [[], []], getConnection: async () => { throw new Error("unexpected getConnection"); } };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: pool };

const { checkDocumentRagAccess } = require("../backend/src/services/ragAccess.service");
const { listRagDocuments } = require("../backend/src/controllers/ragDocuments.controller");
const { saveRagTurn, isOwnedSession } = require("../backend/src/services/chatHistory.service");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  process.stdout.write(`PASS ${passed}: ${name}\n`);
}
function responseStub() {
  return {
    statusCode: 200,
    payload: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; },
  };
}

(async () => {
  await test("STUDENT public-library scope only returns PUBLIC document", async () => {
    let sql = "";
    let params;
    pool.query = async (query, values) => { sql = query; params = values; return [[{ document_id: 11, visibility: "PUBLIC" }], []]; };
    const row = await checkDocumentRagAccess(11, { userId: 5, role: "STUDENT" }, null);
    assert.equal(row.visibility, "PUBLIC");
    assert.match(sql, /d\.visibility = 'PUBLIC'/);
    assert.deepEqual(params, [11]);
  });

  await test("STUDENT class scope checks enrollment and exact class shares", async () => {
    let sql = "";
    let params;
    pool.query = async (query, values) => { sql = query; params = values; return [[{ document_id: 11, visibility: "PRIVATE" }], []]; };
    const row = await checkDocumentRagAccess(11, { userId: 5, role: "STUDENT" }, 7);
    assert.equal(row.visibility, "PRIVATE");
    assert.match(sql, /class_enrollments/);
    assert.match(sql, /class_materials/);
    assert.match(sql, /class_post_documents/);
    assert.deepEqual(params, [11, 7, 5]);
  });

  await test("TEACHER class scope requires both class_teachers and subject_teachers", async () => {
    let sql = "";
    pool.query = async (query) => { sql = query; return [[{ document_id: 12, visibility: "PRIVATE" }], []]; };
    const row = await checkDocumentRagAccess(12, { userId: 8, role: "TEACHER" }, 9);
    assert.equal(row.document_id, 12);
    assert.match(sql, /class_teachers/);
    assert.match(sql, /subject_teachers/);
  });

  await test("ADMIN retains legacy global RAG access path", async () => {
    let sql = "";
    pool.query = async (query) => { sql = query; return [[{ document_id: 13, visibility: "PRIVATE" }], []]; };
    const row = await checkDocumentRagAccess(13, { userId: 1, role: "ADMIN" }, undefined);
    assert.equal(row.document_id, 13);
    assert.match(sql, /d\.uploaded_role = 'ADMIN'/);
  });

  await test("invalid class id fails closed without database access", async () => {
    let calls = 0;
    pool.query = async () => { calls++; return [[], []]; };
    const row = await checkDocumentRagAccess(11, { userId: 5, role: "STUDENT" }, 0);
    assert.equal(row, null);
    assert.equal(calls, 0);
  });

  await test("public library endpoint lists only PUBLIC documents", async () => {
    let sql = "";
    pool.query = async (query) => { sql = query; return [[{ document_id: 1, visibility: "PUBLIC" }], []]; };
    const res = responseStub();
    await listRagDocuments({ user: { userId: 5, role: "STUDENT" }, query: {} }, res);
    assert.equal(res.statusCode, 200);
    assert.match(sql, /d\.visibility = 'PUBLIC'/);
    assert.equal(res.payload.data[0].visibility, "PUBLIC");
  });

  await test("class documents endpoint checks class membership then exact class shares", async () => {
    const calls = [];
    pool.query = async (query, params) => {
      calls.push({ query, params });
      if (calls.length === 1) return [[{ class_id: 7, subject_id: 3, class_name: "Python 01", subject_code: "KD-PY", subject_name: "Python", status: "ACTIVE" }], []];
      return [[{ document_id: 12, visibility: "PRIVATE" }], []];
    };
    const res = responseStub();
    await listRagDocuments({ user: { userId: 5, role: "STUDENT" }, query: { class_id: "7" } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(calls.length, 2);
    assert.match(calls[0].query, /class_enrollments/);
    assert.match(calls[1].query, /class_materials/);
    assert.match(calls[1].query, /class_post_documents/);
    assert.equal(res.payload.context.class_id, 7);
    assert.equal(res.payload.data[0].visibility, "PRIVATE");
  });

  await test("TEACHER class list endpoint checks assigned class and subject", async () => {
    const calls = [];
    pool.query = async (query) => {
      calls.push(query);
      if (calls.length === 1) return [[{ class_id: 9, subject_id: 4, class_name: "Python GV", subject_code: "KD-PY", subject_name: "Python", status: "ACTIVE" }], []];
      return [[{ document_id: 22, visibility: "PRIVATE" }], []];
    };
    const res = responseStub();
    await listRagDocuments({ user: { userId: 8, role: "TEACHER" }, query: { class_id: "9" } }, res);
    assert.equal(res.statusCode, 200);
    assert.match(calls[0], /class_teachers/);
    assert.match(calls[0], /subject_teachers/);
    assert.equal(res.payload.data[0].document_id, 22);
  });

  await test("class documents endpoint denies users outside the class", async () => {
    pool.query = async () => [[], []];
    const res = responseStub();
    await listRagDocuments({ user: { userId: 99, role: "STUDENT" }, query: { class_id: "7" } }, res);
    assert.equal(res.statusCode, 403);
  });

  await test("ADMIN does not use the new classroom selector endpoint", async () => {
    let calls = 0;
    pool.query = async () => { calls++; return [[], []]; };
    const res = responseStub();
    await listRagDocuments({ user: { userId: 1, role: "ADMIN" }, query: {} }, res);
    assert.equal(res.statusCode, 403);
    assert.equal(calls, 0);
  });

  await test("chat history ownership is bound to its stored class context", async () => {
    pool.query = async () => [[{ session_id: 44, class_id: 7 }], []];
    assert.equal(await isOwnedSession(44, 5, 7), true);
    assert.equal(await isOwnedSession(44, 5, 8), false);
    assert.equal(await isOwnedSession(44, 5, null), false);
  });

  await test("chat session cannot be continued under a different class context", async () => {
    let rolledBack = false;
    const connection = {
      beginTransaction: async () => {},
      query: async (sql) => {
        assert.match(sql, /SELECT session_id, class_id/);
        return [[{ session_id: 44, class_id: 7 }], []];
      },
      rollback: async () => { rolledBack = true; },
      commit: async () => {},
      release: () => {},
    };
    pool.getConnection = async () => connection;
    await assert.rejects(
      saveRagTurn({ userId: 5, sessionId: 44, documentId: 12, classId: 8, question: "Q?", answer: "A.", citations: [] }),
      error => error.statusCode === 409 && /không gian học liệu khác/.test(error.message)
    );
    assert.equal(rolledBack, true);
  });

  process.stdout.write(`\n${passed}/12 Day37 AI class-context tests passed.\n`);
})().catch(error => {
  console.error("FAIL", error);
  process.exitCode = 1;
});
