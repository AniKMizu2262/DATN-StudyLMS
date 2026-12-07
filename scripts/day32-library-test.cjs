"use strict";
// Test route với pool và Express giả lập; không đụng MySQL thật.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const root=path.resolve(__dirname,"..");
let queries=[],responseRows=[],failure=null;
const pool={query:async(sql,params=[])=>{queries.push({sql,params});if(failure)throw failure;return [responseRows.shift()??[]];}};
function load(file,dependencies){const m={exports:{}};vm.runInNewContext(fs.readFileSync(path.join(root,file),"utf8"),{module:m,exports:m.exports,require:n=>{if(!(n in dependencies))throw Error(n);return dependencies[n];},console:{error(){}},Number,Object,String,Error});return m.exports;}
const svc=load("backend/src/services/libraryCategory.service.js",{"../config/database":pool});
const routes={};const router={};for(const method of ["get","post","patch","delete"])router[method]=(url,...handlers)=>{routes[method+" "+url]=handlers;};
load("backend/src/routes/library.routes.js",{"express":{Router:()=>router},"../config/database":pool,"../services/libraryCategory.service":svc});
async function invoke(key,req={}){let status=200,data;const res={status(v){status=v;return this;},json(v){data=v;return this;}};const handlers=routes[key];assert.ok(handlers,key);const go=async(i)=>{if(i<handlers.length)await handlers[i](req,res,()=>go(i+1));};await go(0);return {status,data};}
const student={role:"STUDENT",userId:7},admin={role:"ADMIN",userId:1};
function reset(rows=[],err=null){queries=[];responseRows=rows;failure=err;}
let count=0;async function test(name,fn){await fn();count++;console.log("[PASS]",name);}
(async()=>{
 await test("Student library uses JWT membership and filters both links and public documents",async()=>{reset([[{class_id:2}],[{class_id:2,document_id:16}],[{document_id:16}],[{category_id:1}]]);const r=await invoke("get /student",{user:student,query:{student_id:999}});assert.equal(r.status,200);assert.equal(r.data.data.documents[0].document_id,16);assert.equal(queries[0].params[0],7);assert.equal(queries[1].params.join(","),"7,7");assert.match(queries[1].sql,/class_materials/);assert.match(queries[1].sql,/class_post_documents/);assert.match(queries[1].sql,/GROUP BY class_id, document_id/);assert.match(queries[1].sql,/d.subject_id=c.subject_id/);for(const sql of [queries[1].sql,queries[2].sql])for(const condition of ["d.deleted_at IS NULL","d.visibility = 'PUBLIC'","d.status = 'READY'","d.review_status = 'APPROVED'"])assert.ok(sql.includes(condition));assert.match(queries[2].sql,/CASE WHEN d.subject_id IS NULL THEN d.category_id ELSE s.category_id END/);});
 await test("Outside role cannot access student catalog",async()=>{reset();assert.equal((await invoke("get /student",{user:admin})).status,403);assert.equal(queries.length,0);});
 await test("Student cannot manage categories or common documents",async()=>{for(const k of ["post /categories","patch /categories/:id","delete /categories/:id","get /admin/common","patch /admin/common/:id"]){reset();assert.equal((await invoke(k,{user:student})).status,403);assert.equal(queries.length,0);}});
 await test("Category creation trims name",async()=>{reset([{insertId:5}]);assert.equal((await invoke("post /categories",{user:admin,body:{name:"  CNTT  "}})).status,201);assert.equal(queries[0].params[0],"CNTT");});
 await test("Invalid category name rejected",async()=>{reset();assert.equal((await invoke("post /categories",{user:admin,body:{name:" "}})).status,400);assert.equal(queries.length,0);});
 await test("Duplicate name returns conflict",async()=>{reset([],Object.assign(new Error(),{code:"ER_DUP_ENTRY"}));assert.equal((await invoke("post /categories",{user:admin,body:{name:"CNTT"}})).status,409);});
 await test("Category referenced by documents or subjects cannot be deleted",async()=>{reset([],Object.assign(new Error(),{code:"ER_ROW_IS_REFERENCED_2"}));assert.equal((await invoke("delete /categories/:id",{user:admin,params:{id:"1"}})).status,409);});
 await test("Admin reclassifies only non-deleted common documents",async()=>{reset([[{category_id:1}],{affectedRows:1}]);assert.equal((await invoke("patch /admin/common/:id",{user:admin,params:{id:"16"},body:{category_id:"1"}})).status,200);assert.match(queries[1].sql,/subject_id IS NULL AND deleted_at IS NULL/);assert.equal(queries[1].params.join(","),"1,16");});
 await test("Unknown category and invalid ID rejected",async()=>{reset([[]]);assert.equal((await invoke("patch /admin/common/:id",{user:admin,params:{id:"16"},body:{category_id:"9"}})).status,400);reset();assert.equal((await invoke("delete /categories/:id",{user:admin,params:{id:"1 OR 1=1"}})).status,400);assert.equal(queries.length,0);});
 await test("Unclassify common document without affecting other columns",async()=>{reset([{affectedRows:1}]);assert.equal((await invoke("patch /admin/common/:id",{user:admin,params:{id:"16"},body:{category_id:null}})).status,200);assert.equal(queries[0].params[0],null);assert.match(queries[0].sql,/SET category_id=\?/);});
 console.log(`ALL ${count} LIBRARY ROUTE TESTS PASSED (MOCK DATABASE)`);
})().catch(e=>{console.error(e);process.exitCode=1;});
