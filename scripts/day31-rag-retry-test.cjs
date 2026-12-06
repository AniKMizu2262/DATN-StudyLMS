'use strict';
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const target = path.resolve(__dirname, '../backend/src/controllers/documentProcess.controller.js');
const model = 'test-model';
const chunks = [0,1].map(i => ({chunk_index:i,page_number:i+1,text:`page ${i+1}`,char_count:6}));
let doc, rows, backup, calls, failWrite, failPreview, allow, extracted, commits, rollbacks;
const copy = x => structuredClone(x);
function reset(status='PENDING') {
  doc = {document_id:9,subject_id:1,uploaded_by:1,uploaded_role:'TEACHER',file_key:'file.pdf',status,review_status:'APPROVED'};
  rows=[]; calls=0; failWrite=false; failPreview=false; allow=true; extracted=0; commits=0; rollbacks=0; backup=null;
}
function old(i, vector=[1,0,0]) {return {chunk_id:10+i,chunk_index:i,page_number:i+1,text:chunks[i].text,model:vector===null?null:model,dimension:vector===null?null:3,embedding:vector};}
async function query(sql,p) {
  const q=sql.replace(/\s+/g,' ').trim();
  if(q.startsWith('SELECT document_id,')) return [[copy(doc)]];
  if(q.startsWith('SELECT 1 FROM subject_teachers')) return [allow?[{ok:1}]:[]];
  if(q.startsWith('SELECT c.chunk_id')) return [copy(rows).sort((a,b)=>a.chunk_index-b.chunk_index)];
  if(q.startsWith('INSERT INTO rag_chunks')) {const i=p[1];const item=old(i,null);rows.push(item);return [{insertId:item.chunk_id}];}
  if(q.startsWith('INSERT INTO rag_embeddings')) {if(failWrite)throw Error('DB write failed');const row=rows.find(x=>x.chunk_id===p[0]);Object.assign(row,{model:p[1],dimension:p[2],embedding:JSON.parse(p[3])});return [{affectedRows:1}];}
  if(q.startsWith('UPDATE documents')) {doc.status='READY';return [{affectedRows:1}];}
  throw Error('Unexpected query: '+q);
}
const db={query, async getConnection(){return {query,async beginTransaction(){backup=copy({doc,rows});},async commit(){commits++;backup=null;},async rollback(){rollbacks++;({doc,rows}=backup);backup=null;},release(){}};}};
const original=Module._load;
Module._load=function(request,parent,...rest){if(parent?.filename===target){if(request==='../config/database')return db;if(request==='../services/pdf.service')return {extractPdfText:async()=>{extracted++;return {pages:[],totalPages:2};}};if(request==='../services/chunk.service')return {createDocumentChunks:()=>copy(chunks)};if(request==='../services/embedding.service')return {MODEL_NAME:model,EMBEDDING_DIM:3,createEmbedding:async()=>{calls++;return [1,0,0];}};if(request==='../services/sourcePreviewCache.service')return {ensureSourcePreviewCache:async()=>{if(failPreview)throw Error('cache failed');}};}return original.call(this,request,parent,...rest);};
let processDocumentForRag;try{({processDocumentForRag}=require(target));}finally{Module._load=original;}
async function run(role='TEACHER'){const res={statusCode:0,status(c){this.statusCode=c;return this;},json(body){this.body=body;return this;}};await processDocumentForRag({params:{id:'9'},user:{role,userId:1}},res);return res;}
(async()=>{
let count=0;async function test(name,fn){await fn();console.log('[PASS]',name);count++;}
await test('new document',async()=>{reset();assert.equal((await run()).statusCode,200);assert.equal(calls,2);assert.equal(rows.length,2);assert.equal(doc.status,'READY');});
await test('existing valid chunks restored without new embedding',async()=>{reset();rows=[old(0),old(1)];assert.equal((await run()).statusCode,200);assert.equal(calls,0);assert.equal(rows[0].chunk_id,10);assert.equal(doc.status,'READY');});
await test('FAILED repairs missing embedding and missing chunk',async()=>{reset('FAILED');rows=[old(0,null)];assert.equal((await run()).statusCode,200);assert.equal(calls,2);assert.equal(rows[0].chunk_id,10);assert.equal(rows.length,2);});
await test('invalid zero vector repaired',async()=>{reset('FAILED');rows=[old(0,[0,0,0]),old(1)];assert.equal((await run()).statusCode,200);assert.equal(calls,1);});
await test('stale PROCESSING can recover',async()=>{reset('PROCESSING');assert.equal((await run()).statusCode,200);});
await test('READY request is idempotent',async()=>{reset('READY');assert.equal((await run()).statusCode,200);assert.equal(extracted,0);assert.equal(commits,0);});
await test('mismatched legacy chunk not deleted',async()=>{reset();rows=[{...old(0),text:'different'}];const before=copy(rows);assert.equal((await run()).statusCode,409);assert.deepEqual(rows,before);assert.equal(doc.status,'PENDING');});
await test('transaction rollback preserves original chunks',async()=>{reset('FAILED');rows=[old(0,null)];const before=copy(rows);failWrite=true;assert.equal((await run()).statusCode,500);assert.equal(rollbacks,1);assert.deepEqual(rows,before);assert.equal(doc.status,'FAILED');});
await test('preview failure does not undo READY',async()=>{reset();failPreview=true;const r=await run();assert.equal(r.statusCode,200);assert.equal(r.body.data.preview_status,'UNAVAILABLE');assert.equal(doc.status,'READY');});
await test('unapproved and unauthorized denied',async()=>{reset();doc.review_status='PENDING';assert.equal((await run()).statusCode,409);doc.review_status='APPROVED';allow=false;assert.equal((await run()).statusCode,403);assert.equal((await run('STUDENT')).statusCode,403);assert.equal(extracted,0);});
console.log(`ALL ${count} RAG RETRY TESTS PASSED (MOCK DATABASE)`);
})().catch(e=>{console.error(e);process.exitCode=1;});
