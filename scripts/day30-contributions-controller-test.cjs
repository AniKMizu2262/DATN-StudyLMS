'use strict';
// Unit test: use a fake database, no real user accounts or PDF data.
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const controllerPath = path.resolve(__dirname, '../backend/src/controllers/document.controller.js');
let scenario, insert, updates, queries;
const fakePool = { query: async (sql, params=[]) => {
  queries.push({sql, params});
  if (/INSERT INTO documents/.test(sql)) { insert = params; assert.equal((sql.match(/\?/g)||[]).length, params.length); return [{insertId: 42}]; }
  if (/SELECT class_id, subject_id, status FROM classes/.test(sql)) return [scenario.classroom ? [scenario.classroom] : []];
  if (/FROM class_teachers/.test(sql)) return [scenario.classTeacher ? [{}] : []];
  if (/FROM subjects s/.test(sql)) return [scenario.subjectExists ? [{subject_id: 7}] : []];
  if (/FROM subject_teachers/.test(sql)) return [scenario.subjectTeacher ? [{}] : []];
  if (/SELECT document_id, subject_id/.test(sql)) return [scenario.doc ? [scenario.doc] : []];
  if (/UPDATE documents/.test(sql)) { updates.push({sql,params}); return [{affectedRows:1}]; }
  throw Error('Unexpected query: '+sql);
}};
const load = Module._load;
Module._load = function(name, parent, main) { if (name === '../config/database' && parent.filename === controllerPath) return fakePool; return load.call(this,name,parent,main); };
const ctrl = require(controllerPath);
Module._load = load;
let count = 0;
function res() { return { code: 200, status(n){this.code=n;return this;}, json(value){this.value=value;return this;} }; }
function setup(opts={}) { scenario={classroom:{class_id:4,subject_id:7,status:'ACTIVE'},classTeacher:true,subjectTeacher:true,subjectExists:true,...opts}; insert=null; updates=[]; queries=[]; }
async function upload(label,role,body,expected,review,opts={}) {
  setup(opts); const dir=await fs.mkdtemp(path.join(os.tmpdir(),'kd-test-')); const filePath=path.join(dir,'fake.pdf'); await fs.writeFile(filePath,'%PDF-test');
  try {
    const r=res(); await ctrl.uploadDocument({user:{role,userId:5},body:{title:'Test',...body},file:{path:filePath,filename:'fake.pdf',mimetype:'application/pdf',size:opts.size||9}},r);
    assert.equal(r.code,expected,JSON.stringify(r.value));
    if (expected===201) { assert.equal(r.value.data.review_status,review); assert.equal(insert[9],role); assert.equal(insert[11],review); assert.equal(insert[12],review==='APPROVED'?5:null); await fs.access(filePath); }
    else { assert.equal(insert,null); await assert.rejects(fs.access(filePath)); }
    console.log('[PASS]',label); count++;
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
}
(async()=>{
  await upload('Student shared contribution cannot self-approve','STUDENT',{review_status:'APPROVED', uploaded_role:'ADMIN'},201,'PENDING');
  await upload('Student subject contribution','STUDENT',{subject_id:'7',contribution_note:'Nguồn'},201,'PENDING');
  await upload('Student invalid subject','STUDENT',{subject_id:'7'},400,null,{subjectExists:false});
  await upload('Student cannot mark OFFICIAL','STUDENT',{source_type:'OFFICIAL'},400);
  await upload('Student cannot choose PRIVATE','STUDENT',{visibility:'PRIVATE'},400);
  await upload('Student cannot upload to class','STUDENT',{class_id:'4'},403);
  await upload('Student size limit','STUDENT',{},400,null,{size:201*1024*1024});
  await upload('Teacher assigned subject auto-approved','TEACHER',{subject_id:'7'},201,'APPROVED');
  await upload('Teacher unassigned subject blocked','TEACHER',{subject_id:'7'},403,null,{subjectTeacher:false});
  await upload('Teacher cannot upload shared','TEACHER',{},403);
  await upload('Admin shared auto-approved','ADMIN',{},201,'APPROVED');
  await upload('Admin cannot upload arbitrary subject','ADMIN',{subject_id:'7'},403);
  await upload('Admin class upload auto-approved','ADMIN',{class_id:'4'},201,'APPROVED'); assert.equal(insert[0],7);
  await upload('Teacher class upload auto-approved','TEACHER',{class_id:'4'},201,'APPROVED'); assert.equal(insert[0],7);
  await upload('Teacher outside class denied','TEACHER',{class_id:'4'},403,null,{classTeacher:false});
  await upload('Teacher outside subject denied even if class assigned','TEACHER',{class_id:'4'},403,null,{subjectTeacher:false});
  await upload('Archived class denied','ADMIN',{class_id:'4'},409,null,{classroom:{class_id:4,subject_id:7,status:'ARCHIVED'}});
  await upload('Mismatched class subject denied','ADMIN',{class_id:'4',subject_id:'8'},400);
  await upload('Class private upload denied','ADMIN',{class_id:'4',visibility:'PRIVATE'},400);
  for (const review of ['APPROVED','PENDING','REJECTED']) {
    setup({doc:{document_id:42,subject_id:null,title:'Before',review_status:review}});
    const r=res(); await ctrl.updateDocument({params:{id:'42'},user:{role:'ADMIN',userId:5},body:{title:'After'}},r);
    assert.equal(r.code,200);assert(!updates[0].sql.includes('review_status')); console.log('[PASS] metadata preserves '+review);count++;
    setup({doc:{document_id:42,subject_id:null,review_status:review}});
    const r2=res();await ctrl.restoreDocument({params:{id:'42'},user:{role:'ADMIN',userId:5}},r2);if (review === 'REJECTED') { assert.equal(r2.code,409); assert.equal(updates.length,0); } else { assert.equal(r2.code,200); assert(!updates[0].sql.split('WHERE')[0].includes('review_status')); } console.log('[PASS] restore policy '+review);count++;
  }
  console.log(`ALL ${count} CONTROLLER TESTS PASSED (MOCK DATABASE)`);
})().catch(e=>{console.error(e);process.exitCode=1;});
