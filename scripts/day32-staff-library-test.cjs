"use strict";
// Kiểm thử các quyền thư viện mới và quyền RAG đã có, không kết nối MySQL thật.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const root = path.resolve(__dirname,"..");
let calls = [], responses = [];
const pool = {query: async (sql, params=[]) => { calls.push({sql,params}); return [responses.shift()??[]]; }};
function load(file, dependencies) {
  const module={exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(root,file),"utf8"),{module,exports:module.exports,require:n=>{if(!(n in dependencies))throw Error(n);return dependencies[n];},console:{error(){}},Number,Object,String,Error});
  return module.exports;
}
const service=load("backend/src/services/libraryCategory.service.js",{"../config/database":pool});
const routes={}, router={};
for(const method of ["get","post","patch","delete"])router[method]=(url,...handlers)=>{routes[method+" "+url]=handlers;};
load("backend/src/routes/library.routes.js",{"express":{Router:()=>router},"../config/database":pool,"../services/libraryCategory.service":service});
const rag=load("backend/src/services/ragAccess.service.js",{"../config/database":pool});
const admin={role:"ADMIN",userId:1},teacher={role:"TEACHER",userId:4},student={role:"STUDENT",userId:7};
const reset=(rows=[])=>{calls=[];responses=rows;};
async function invoke(key,req){let status=200,data;const res={status(v){status=v;return this;},json(v){data=v;return this;}};const handlers=routes[key];async function go(i){if(i<handlers.length)await handlers[i](req,res,()=>go(i+1));}await go(0);return {status,data};}
let count=0;async function test(name,fn){await fn();count++;console.log("[PASS]",name);}
(async()=>{
 await test("ADMIN catalog only public, approved, READY, non-deleted",async()=>{reset([[{document_id:12}],[{category_id:1}]]);const r=await invoke("get /staff",{user:admin});assert.equal(r.status,200);assert.equal(r.data.data.documents[0].document_id,12);assert.equal(calls.length,2);for(const condition of ["d.visibility = 'PUBLIC'","d.deleted_at IS NULL","d.status = 'READY'","d.review_status = 'APPROVED'"])assert.ok(calls[0].sql.includes(condition));assert.ok(!calls[0].sql.includes("OR EXISTS"));});
 await test("TEACHER can additionally read approved ready assigned-subject documents",async()=>{reset([[{subject_id:2}],[{document_id:15,visibility:"PRIVATE"}],[{category_id:1}]]);const r=await invoke("get /staff",{user:teacher,query:{teacher_id:999}});assert.equal(r.status,200);assert.equal(r.data.data.managed_subject_ids[0],2);assert.equal(calls[0].params[0],4);assert.equal(calls[1].params[0],4);assert.match(calls[1].sql,/st.subject_id=d.subject_id AND st.teacher_id=\?/);for(const condition of ["d.deleted_at IS NULL","d.status = 'READY'","d.review_status = 'APPROVED'"])assert.ok(calls[1].sql.includes(condition));});
 await test("Student and unknown roles cannot access staff endpoint",async()=>{for(const user of [student,{role:"OTHER",userId:3},undefined]){reset();assert.equal((await invoke("get /staff",{user})).status,403);assert.equal(calls.length,0);}});
 await test("Invalid staff JWT user ID rejected before SQL",async()=>{reset();assert.equal((await invoke("get /staff",{user:{role:"ADMIN",userId:"abc"}})).status,400);assert.equal(calls.length,0);});
 await test("Teacher still cannot mutate categories or common documents",async()=>{for(const k of ["post /categories","patch /categories/:id","delete /categories/:id","get /admin/common","patch /admin/common/:id"]){reset();assert.equal((await invoke(k,{user:teacher})).status,403);assert.equal(calls.length,0);}});
 await test("ADMIN RAG permission uses existing public/common policy",async()=>{reset([[{document_id:12}]]);assert.equal((await rag.checkDocumentRagAccess(12,admin)).document_id,12);assert.equal(calls[0].params.join(","),"12,ADMIN,1,ADMIN");for(const condition of ["d.deleted_at IS NULL","d.status = 'READY'","d.review_status = 'APPROVED'","d.subject_id IS NULL","? = 'ADMIN'"])assert.ok(calls[0].sql.includes(condition));reset([[]]);assert.equal(await rag.checkDocumentRagAccess(99,admin),null);});
 await test("Student RAG permission remains unchanged",async()=>{reset([[]]);assert.equal(await rag.checkDocumentRagAccess(99,student),null);assert.equal(calls[0].params.join(","),"99,STUDENT,7,STUDENT");});
 console.log(`ALL ${count} STAFF LIBRARY AND ADMIN AI TESTS PASSED (MOCK DATABASE)`);
})().catch(e=>{console.error(e);process.exitCode=1;});
