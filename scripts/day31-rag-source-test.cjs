"use strict";
const assert = require('node:assert/strict');
const path = require('node:path');
const base = path.join(__dirname, '../backend/src');
const mock = (file, exports) => {
  const id = require.resolve(path.join(base, file));
  require.cache[id] = {id, filename:id, loaded:true, exports};
};
let queryCount = 0, searchCount = 0, modelCount=0, saveCount=0, canAccess=true;
const rows = [{document_id:10,chunk_id:51,page_number:49,text:'YOU TRY IT! x = 6; 6 = x; x*y = 3+4; xy = 3+4'}, {document_id:10,chunk_id:52,page_number:49,text:'Python assignment rules.'}];
mock('config/database', {query: async (sql, args) => { queryCount++; assert.match(sql,/anchor_chunk\.document_id = \? AND anchor_chunk\.chunk_id = \?/); assert.match(sql,/d\.review_status = 'APPROVED'/); assert.match(sql,/LIMIT 6/); return [args[0]===10 && args[1]===51 ? rows : []]; }});
mock('services/vectorSearch.service',{searchDocumentChunks:async (doc,question,k)=>{searchCount++;assert.equal(k,3);return rows.map((row,i)=>({...row,score:i===0?.8:.1}));}});
mock('services/ragAccess.service',{checkDocumentRagAccess:async()=>canAccess?{document_id:10}:null});
mock('services/llm.service',{generateAnswer:async(question,context)=>{modelCount++;assert.match(question,/lời giải của AI/);assert.match(context,/\[NGUỒN 1\]/);return {answer:'Đề bài [NGUỒN 1]. Lời giải: $x = 6$.',model:'mock'};}});
mock('services/chatHistory.service',{isOwnedSession:async()=>true,saveRagTurn:async(turn)=>{saveCount++;assert.match(turn.answer,/`x = 6`/);return 1;}});
const {normalizeAnswerFormat:f}=require(path.join(base,'services/ragAnswerFormat.service'));
const {buildRagContext}=require(path.join(base,'services/ragContext.service'));
const {askRag}=require(path.join(base,'controllers/rag.controller'));
const cases=[['$x = 6$ [NGUỒN 1]','`x = 6` [NGUỒN 1]'],['$6 = x$','`6 = x`'],['$x*y = 3+4$','`x*y = 3+4`'],['$xy = 3+4$','`xy = 3+4`'],['$3+4=7$','3+4=7'],['$5$','5'],['Giá $5 và $10','Giá $5 và $10'],['$5 + $10','$5 + $10'],['`$x = 6$`','`$x = 6$`'],['```python\n$x = 6$\n```','```python\n$x = 6$\n```'],['$$x = 6$$','$$x = 6$$'],['$\\frac{1}{2}$','$\\frac{1}{2}$']];
async function call(body){let code=200, result; const res={status(n){code=n;return this;},json(v){result=v;return this;}};await askRag({body,user:{userId:1,role:'STUDENT'}},res);return {code,result};}
(async()=>{
for(const [input,expected] of cases)assert.equal(f(input),expected,input);console.log('PASS 12 format cases');
const normal=await buildRagContext(10,'Python');assert.equal(normal.citations.length,1);assert.equal(normal.citations[0].score,.8);assert.equal(searchCount,1);console.log('PASS normal top-K and score threshold');
const focused=await buildRagContext(10,'Giải thích',51);assert.equal(focused.citations.length,2);assert.equal(focused.citations[0].chunk_id,51);assert.equal(focused.citations[0].score,undefined);assert.equal(searchCount,1);console.log('PASS focused source without vector search or fabricated score');
assert.equal((await buildRagContext(99,'Giải thích',51)).hasContext,false);console.log('PASS cross-document source denied');
const good=await call({document_id:10,question:'Giải thích',source_chunk_id:51});assert.equal(good.code,200);assert.equal(good.result.data.citations[0].chunk_id,51);assert.equal(saveCount,1);console.log('PASS focused answer and history');
const missing=await call({document_id:10,question:'Giải thích',source_chunk_id:999});assert.equal(missing.code,404);assert.equal(modelCount,1);console.log('PASS missing source does not invoke model');
const invalid=await call({document_id:10,question:'Giải thích',source_chunk_id:'abc'});assert.equal(invalid.code,400);console.log('PASS invalid source ID');
canAccess=false;const before=queryCount;const denied=await call({document_id:10,question:'Giải thích',source_chunk_id:51});assert.equal(denied.code,403);assert.equal(queryCount,before);console.log('PASS permission checked before lookup');
console.log('ALL DAY31 RAG TESTS PASSED (MOCKS)');
})().catch(e=>{console.error(e);process.exitCode=1;});
