"use strict";
const assert = require('node:assert/strict');
const { generateAnswer } = require('../backend/src/services/llm.service');
const original = global.fetch;
const env = ['GEMINI_API_KEY','GEMINI_MODEL','OPENAI_API_KEY','OPENAI_MODEL','OPENROUTER_API_KEY','OPENROUTER_ENABLED','OPENROUTER_MODEL'];
const saved = Object.fromEntries(env.map(k=>[k,process.env[k]]));
let calls = [], plan = {};
function reset(){
  Object.assign(process.env,{GEMINI_API_KEY:'mock-g',GEMINI_MODEL:'gemini-test',OPENAI_API_KEY:'mock-o',OPENAI_MODEL:'gpt-test',OPENROUTER_API_KEY:'mock-r',OPENROUTER_ENABLED:'1',OPENROUTER_MODEL:'test/free:free'});
  calls=[];plan={};
}
global.fetch=async (url, opts)=>{
  const name=url.startsWith('https://generativelanguage.googleapis.com/')?'Gemini':url.startsWith('https://api.openai.com/')?'OpenAI':'OpenRouter';
  calls.push(name);
  const body=JSON.parse(opts.body);
  if(name==='Gemini'){assert.equal(opts.headers['x-goog-api-key'],'mock-g');assert.match(url,/gemini-test:generateContent$/);assert.match(body.systemInstruction.parts[0].text,/trích dẫn/i);}
  else {assert.equal(opts.headers.Authorization,name==='OpenAI'?'Bearer mock-o':'Bearer mock-r');assert.match(body.messages[1].content,/NGỮ CẢNH TÀI LIỆU/);if(name==='OpenAI'){assert.equal(body.max_completion_tokens,4000);assert.equal(body.store,false);}else assert.equal(body.model,'test/free:free');}
  assert(opts.signal);
  const action=plan[name]||200;
  if(action==='network')throw new Error('mock');
  if(typeof action==='number'&&action!==200)return {ok:false,status:action,json:async()=>({error:{message:'mock'}})};
  let data=name==='Gemini'?{candidates:[{finishReason:'STOP',content:{parts:[{text:'hidden',thought:true},{text:'Trả lời [NGUỒN 1]'}]}}],modelVersion:'gemini-test'}:{choices:[{finish_reason:'stop',message:{content:'Trả lời [NGUỒN 1]'}}],model:body.model};
  if(action==='empty')data={};
  if(action==='truncated') {if(name==='Gemini')data.candidates[0].finishReason='MAX_TOKENS';else data.choices[0].finish_reason='length';}
  return {ok:true,status:200,json:async()=>data};
};
const ask=(options)=>generateAnswer('Giải thích','[NGUỒN 1] context',options);
let passed=0;
async function test(label,fn){reset();await fn();passed++;console.log('[PASS]',label);}
(async()=>{
  await test('Gemini success never calls GPT or Free',async()=>{assert.deepEqual(await ask(),{answer:'Trả lời [NGUỒN 1]',model:'google/gemini-test'});assert.deepEqual(calls,['Gemini']);});
  await test('Gemini 503 -> GPT',async()=>{plan.Gemini=503;assert.equal((await ask()).model,'gpt-test');assert.deepEqual(calls,['Gemini','OpenAI']);});
  await test('Gemini 503 and GPT quota -> Free last',async()=>{plan={Gemini:503,OpenAI:429};assert.equal((await ask()).model,'test/free:free');assert.deepEqual(calls,['Gemini','OpenAI','OpenRouter']);});
  await test('Free disabled explicitly',async()=>{process.env.OPENROUTER_ENABLED='0';plan={Gemini:503,OpenAI:429};await assert.rejects(ask());assert.deepEqual(calls,['Gemini','OpenAI']);});
  await test('Free disabled by default',async()=>{delete process.env.OPENROUTER_ENABLED;plan={Gemini:503,OpenAI:429};await assert.rejects(ask());assert.deepEqual(calls,['Gemini','OpenAI']);});
  await test('Missing GPT key skipped',async()=>{delete process.env.OPENAI_API_KEY;plan.Gemini=503;await ask();assert.deepEqual(calls,['Gemini','OpenRouter']);});
  await test('Paid OpenRouter model cannot be invoked',async()=>{process.env.OPENROUTER_MODEL='paid-model';plan={Gemini:503,OpenAI:429};await assert.rejects(ask());assert.deepEqual(calls,['Gemini','OpenAI']);});
  await test('Incomplete answer falls back',async()=>{plan={Gemini:'truncated',OpenAI:'empty'};await ask();assert.deepEqual(calls,['Gemini','OpenAI','OpenRouter']);});
  await test('Validation retry advances provider without repeating',async()=>{const attemptedProviders=new Set();await ask({attemptedProviders});await ask({attemptedProviders});assert.deepEqual(calls,['Gemini','OpenAI']);});
  await test('Validation retry does not repeat failed Gemini or GPT',async()=>{const attemptedProviders=new Set();plan.Gemini=503;await ask({attemptedProviders});await ask({attemptedProviders});await assert.rejects(ask({attemptedProviders}));assert.deepEqual(calls,['Gemini','OpenAI','OpenRouter']);});
  await test('Network and all provider failures are bounded',async()=>{plan={Gemini:'network',OpenAI:503,OpenRouter:503};await assert.rejects(ask());assert.deepEqual(calls,['Gemini','OpenAI','OpenRouter']);});
  await test('No credentials means zero requests',async()=>{for(const k of ['GEMINI_API_KEY','OPENAI_API_KEY','OPENROUTER_API_KEY'])delete process.env[k];await assert.rejects(ask());assert.deepEqual(calls,[]);});
  console.log(`ALL ${passed} PROVIDER FALLBACK TESTS PASSED (MOCK HTTP)`);
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{global.fetch=original;for(const k of env){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}});
