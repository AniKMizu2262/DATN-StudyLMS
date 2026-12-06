"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");
const base = path.join(__dirname, "../backend/src");
const mock = (file, exports) => { const id = require.resolve(path.join(base,file)); require.cache[id] = {id,filename:id,loaded:true,exports}; };
let pageCount=2, destroyed=0, parserCount=0, modelCount=0, saveCount=0, allowed=true, owned=true, relevant=true, lastSaved;
const pdfPages=[{num:1,text:"Python là ngôn ngữ lập trình. Phép gán x = 6 là hợp lệ."},{num:2,text:"Biến có thể nhận giá trị. Ví dụ xy = 3 + 4."}];
const load=Module._load;
Module._load=function(request,...args){if(request==='pdf-parse')return {PDFParse:class{constructor(){parserCount++}async getInfo(){return {total:pageCount}}async getText(){return {pages:pdfPages,total:pageCount}}async destroy(){destroyed++}}};return load.call(this,request,...args)};
const service=require(path.join(base,"services/ragAttachment.service"));
mock('services/ragAccess.service',{checkDocumentRagAccess:async()=>allowed?{document_id:10}:null});
mock('services/ragContext.service',{buildRagContext:async()=>relevant?{hasContext:true,citations:[{source_number:1,document_id:10,chunk_id:51,page_number:49}],context:'[NGUỒN 1] Python assignment'}:{hasContext:false,citations:[],context:''}});
mock('services/llm.service',{generateAnswer:async(question,context)=>{modelCount++;assert.match(question,/PDF riêng/);assert.match(context,/PDF riêng đính kèm/);return {answer:relevant?'Học liệu [NGUỒN 1]. PDF riêng [NGUỒN 2].':'PDF riêng [NGUỒN 1].',model:'mock'};}});
mock('services/chatHistory.service',{isOwnedSession:async()=>owned,saveRagTurn:async(turn)=>{saveCount++;lastSaved=turn;return 7;}});
const {askRag}=require(path.join(base,'controllers/rag.controller'));
const file={originalname:'private.pdf',buffer:Buffer.from('%PDF-1.7 mock')};
let passes=0;
async function test(name,fn){await fn();passes++;console.log('[PASS]',name);}
async function call(overrides={},f=file){let status=200,result;const res={status(v){status=v;return this;},json(v){result=v;return this;}};await askRag({body:{document_id:'10',question:'So sánh Python',...overrides},user:{userId:1,role:'STUDENT'},file:f},res);return {status,result};}
(async()=>{
await test('small PDF preserves both pages',async()=>{const a=await service.readAttachment(file,'Python');assert.equal(a.sources.length,2);assert.equal(a.partial,false);assert.equal(a.sources[1].page_number,2);assert.equal(destroyed,1)});
await test('invalid extension and signature rejected before parser',async()=>{const n=parserCount;await assert.rejects(service.readAttachment({...file,originalname:'test.docx'},'x'),/PDF hợp lệ/);await assert.rejects(service.readAttachment({...file,buffer:Buffer.from('not pdf')},'x'),/PDF hợp lệ/);assert.equal(parserCount,n)});
await test('over page cap rejected and parser destroyed',async()=>{pageCount=101;const n=destroyed;await assert.rejects(service.readAttachment(file,'x'),/100 trang/);assert.equal(destroyed,n+1);pageCount=2});
await test('large text selection bounded and relevant',()=>{const pages=Array.from({length:20},(_,i)=>({pageNumber:i+1,text:('ordinary text '.repeat(100)+(i===19?' uniqueXYZ':'')).trim()}));const r=service.selectAttachmentSources(pages,'uniqueXYZ','test.pdf');assert(r.partial);assert(r.sources.some(x=>x.page_number===20));assert(r.sources.reduce((n,x)=>n+x.excerpt.length,0)<=12000)});
await test('scan or empty text rejected',()=>assert.throws(()=>service.selectAttachmentSources([{pageNumber:1,text:''}],'x','x.pdf'),/OCR/));
await test('combined context keeps real library ID and external metadata',async()=>{const a=await service.readAttachment(file,'Python');const m=service.mergeAttachmentContext({citations:[{source_number:1,document_id:10,chunk_id:51}],context:'[NGUỒN 1] original'},a);assert.equal(m.citations[0].chunk_id,51);assert.equal(m.citations[1].source_number,2);assert.equal(m.citations[1].document_id,undefined);assert.equal(m.citations[1].file_name,'private.pdf')});
await test('controller compares both and saves citation metadata',async()=>{const r=await call();assert.equal(r.status,200);assert.equal(r.result.data.citations.length,2);assert.equal(lastSaved.citations[1].source_type,'attachment');assert.equal(lastSaved.citations[1].file_name,'private.pdf');assert(!('buffer' in lastSaved.citations[1]))});
await test('no library hit still answers with external source only',async()=>{relevant=false;const r=await call();assert.equal(r.status,200);assert.equal(r.result.data.citations[0].source_type,'attachment');relevant=true});
await test('denied library access before parser or LLM',async()=>{allowed=false;const n=parserCount,m=modelCount;assert.equal((await call()).status,403);assert.equal(parserCount,n);assert.equal(modelCount,m);allowed=true});
await test('foreign session denied before parser',async()=>{owned=false;const n=parserCount;assert.equal((await call({session_id:'12'})).status,404);assert.equal(parserCount,n);owned=true});
await test('missing selected library source never falls through to attachment',async()=>{relevant=false;const n=parserCount;assert.equal((await call({source_chunk_id:'51'})).status,404);assert.equal(parserCount,n);relevant=true});
await test('invalid file returns 400 and no model call',async()=>{const n=modelCount;assert.equal((await call({}, {...file,originalname:'x.docx'})).status,400);assert.equal(modelCount,n)});
console.log(`ALL ${passes} ATTACHMENT TESTS PASSED (MOCK PDF/DB/LLM)`);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{Module._load=load});
