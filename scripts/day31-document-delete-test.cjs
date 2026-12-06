'use strict';
// Mock SQL and filesystem; never modify the real database or uploaded PDFs.
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const target = path.resolve(__dirname, '../backend/src/controllers/document.controller.js');
let opts, events, doc;
const connection = {
  async beginTransaction() { events.push('begin'); },
  async commit() { events.push('commit'); },
  async rollback() { events.push('rollback'); },
  release() { events.push('release'); },
  async query(sql, params) {
    events.push(sql);
    if (/SELECT document_id, subject_id/.test(sql)) return [doc ? [doc] : []];
    if (/FROM subject_teachers/.test(sql)) return [opts.assigned === false ? [] : [{}]];
    if (/SELECT document_id FROM documents WHERE file_key/.test(sql)) return [opts.shared ? [{}] : []];
    if (/DELETE FROM documents/.test(sql) && opts.fail) throw Object.assign(new Error('simulated FK restriction'), {code:'ER_ROW_IS_REFERENCED_2'});
    if (/^(DELETE|UPDATE)/.test(sql.trim())) return [{affectedRows:1}];
    throw Error('Unexpected SQL: '+sql);
  },
};
const fakePool = { getConnection: async()=>connection, query:(...args)=>connection.query(...args) };
const fakeFs = { realpath: async p=>p, unlink:async p=>{assert(events.includes('commit'));events.push('unlink:'+p);if(opts.diskFail) throw Object.assign(Error('simulated disk lock'),{code:'EBUSY'});} };
const load=Module._load;
Module._load=function(name,parent,main){if(parent.filename===target){if(name==='../config/database')return fakePool;if(name==='fs/promises')return fakeFs;}return load.call(this,name,parent,main);};
const controller=require(target); Module._load=load;
const user={role:'TEACHER',userId:7};
async function run(name, options, expected, mode, checks, method='deleteDocument') {
  opts=options;events=[];doc={document_id:13,subject_id:1,uploaded_by:9,uploaded_role:'STUDENT',file_key:'test.pdf',review_status:'REJECTED',status:'PENDING',deleted_at:null,...options.doc};
  const res={status(n){this.code=n;return this;},json(v){this.value=v;return this;}};
  await controller[method]({params:{id:'13'},user:options.user||user},res);
  assert.equal(res.code,expected,JSON.stringify(res.value));
  if(mode)assert.equal(res.value.data.deletion_mode,mode);
  checks?.(res);
  console.log('[PASS]',name);
}
const unlinks=()=>events.filter(e=>e.startsWith('unlink:'));
const deletes=()=>events.filter(e=>/^DELETE/.test(e));
(async()=>{
  await run('approved soft delete',{doc:{review_status:'APPROVED',status:'READY'}},200,'SOFT',()=>{assert.equal(deletes().length,0);assert.equal(unlinks().length,0);});
  await run('rejected hard delete',{},200,'PERMANENT',()=>{assert.equal(deletes().length,6);assert.equal(unlinks().length,3);});
  await run('legacy rejected in trash',{doc:{deleted_at:'2026-12-01'}},200,'PERMANENT',()=>assert.equal(unlinks().length,3));
  await run('pending blocked',{doc:{review_status:'PENDING'}},409,null,()=>assert.equal(deletes().length,0));
  await run('processing blocked',{doc:{status:'PROCESSING'}},409,null,()=>assert.equal(deletes().length,0));
  await run('outside subject denied',{assigned:false},403,null,()=>assert.equal(unlinks().length,0));
  await run('student denied',{user:{role:'STUDENT',userId:9}},403,null,()=>assert.equal(deletes().length,0));
  await run('FK failure rolls back; file preserved',{fail:true},409,null,()=>{assert(events.includes('rollback'));assert.equal(unlinks().length,0);});
  await run('shared file preserved',{shared:true},200,'PERMANENT',r=>{assert.equal(unlinks().length,0);assert(r.value.data.cleanup_warning);});
  await run('unsafe filename not removed',{doc:{file_key:'../secret.pdf'}},200,'PERMANENT',r=>{assert.equal(unlinks().length,0);assert(r.value.data.cleanup_warning);});
  await run('disk cleanup warning',{diskFail:true},200,'PERMANENT',r=>assert(r.value.data.cleanup_warning));
  await run('rejected restore denied',{doc:{deleted_at:'2026-12-01'}},409,null,()=>{},'restoreDocument');
  await run('approved restore allowed',{doc:{review_status:'APPROVED',deleted_at:'2026-12-01'}},200,null,()=>assert.equal(unlinks().length,0),'restoreDocument');
  await run('admin shared rejected',{doc:{subject_id:null},user:{role:'ADMIN',userId:1}},200,'PERMANENT');
  console.log('ALL 14 DOCUMENT DELETE TESTS PASSED (MOCK DATABASE/FILES)');
})().catch(e=>{console.error(e);process.exitCode=1;});
