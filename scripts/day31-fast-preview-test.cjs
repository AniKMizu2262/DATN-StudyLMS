'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

(async () => {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'kd-preview-'));
    const backend = path.join(temp, 'backend');
    const service = path.join(backend, 'src/services/sourcePreviewCache.service.js');
    const controller = path.join(backend, 'src/controllers/ragSource.controller.js');
    const cacheDir = path.join(backend, 'storage/rag-previews');
    let count = 0;
    const pass = name => { count++; console.log('[PASS]', name); };
    try {
        for (const file of [service, controller]) {
            await fs.mkdir(path.dirname(file), { recursive: true });
            await fs.copyFile(path.join(__dirname, '..', path.relative(temp, file)), file);
        }
        const { ensureSourcePreviewCache, getCachedPageText } = require(service);
        const pages = [{ pageNumber: 1, text: 'Dòng 1\nDòng 2' }, { pageNumber: 2, text: 'x = 6\n$5\n<b>text</b>' }];
        await fs.mkdir(cacheDir, { recursive: true });
        const legacy = path.join(cacheDir, 'sample.json');
        const old = JSON.stringify({pages:[{page_number:1,readable_markdown:'# Old Docling'}]});
        await fs.writeFile(legacy, old);
        await ensureSourcePreviewCache(9, 'sample.pdf', pages);
        assert.equal(await getCachedPageText('sample.pdf', 2, 9), pages[1].text);
        pass('full-page text retained exactly');
        assert.equal(await fs.readFile(legacy, 'utf8'), old);
        pass('old Docling cache untouched');
        assert.equal(await getCachedPageText('sample.pdf', 2, 8), null);
        assert.equal(await getCachedPageText('sample.pdf', 3, 9), null);
        assert.equal(await getCachedPageText('absent.pdf', 1, 9), null);
        pass('wrong document, missing page and missing cache rejected');
        await assert.rejects(ensureSourcePreviewCache(9, '../bad.pdf', pages));
        await assert.rejects(ensureSourcePreviewCache(9, 'sample.pdf', [pages[0],pages[0]]));
        pass('invalid cache keys and duplicate pages rejected');
        await ensureSourcePreviewCache(9, 'sample.pdf', pages);
        assert.equal((await fs.readdir(cacheDir)).some(f => f.endsWith('.tmp')), false);
        pass('repeat write without temporary file leaks');
        let allow = true, pageNumber = 1, queries = 0;
        const original = Module._load;
        Module._load = function (request, parent, ...rest) {
            if (parent?.filename === controller) {
                if (request === '../config/database') return {query:async () => {queries++; return [[{document_id:9,chunk_id:11,page_number:pageNumber,text:'Original chunk',file_key:'sample.pdf'}]];}};
                if (request === '../services/ragAccess.service') return {checkDocumentRagAccess:async () => allow ? {document_id:9} : null};
            }
            return original.call(this, request, parent, ...rest);
        };
        let getRagSource;
        try { ({ getRagSource } = require(controller)); } finally { Module._load = original; }
        async function read() {
            const res = { status(c){this.code=c;return this;},json(body){this.body=body;return this;},set(){} };
            await getRagSource({params:{documentId:'9',chunkId:'11'},user:{role:'STUDENT',userId:1}},res);
            return res;
        }
        let r = await read();
        assert.equal(r.body.data.readable_markdown, '# Old Docling');
        assert.equal(r.body.data.readable_text, null);
        pass('existing rich preview preferred');
        pageNumber = 2; r = await read();
        assert.equal(r.body.data.readable_text, pages[1].text);
        assert.equal(r.body.data.readable_scope, 'page');
        assert.equal(r.body.data.chunk_id,11);
        pass('fast full-page source preserves citation identity');
        pageNumber = 3; r = await read();
        assert.equal(r.body.data.readable_text,null);
        assert.equal(r.body.data.readable_scope,null);
        assert.equal(r.body.data.content,'Original chunk');
        pass('missing cache falls back to original chunk');
        allow=false; const before=queries; r=await read();
        assert.equal(r.code,403); assert.equal(queries,before);
        pass('access checked before source lookup');
        console.log(`ALL ${count} FAST PREVIEW TESTS PASSED`);
    } finally { await fs.rm(temp,{recursive:true,force:true}); }
})().catch(e=>{console.error(e);process.exitCode=1;});
