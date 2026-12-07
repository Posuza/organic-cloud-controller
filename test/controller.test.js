import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
const req=(path,method='GET')=>worker.fetch(new Request('https://example.test'+path,{method}));
test('health',async()=>{const r=await req('/api/v1/health');assert.equal(r.status,200);assert.equal((await r.json()).status,'ok')});
test('dashboard',async()=>{const r=await req('/');assert.equal(r.status,200);assert.match(await r.text(),/Organic Cloud Controller/)});
test('empty inventory',async()=>{assert.deepEqual(await (await req('/api/v1/servers')).json(),{servers:[],configured:false})});
test('reject writes and unknown routes',async()=>{assert.equal((await req('/api/v1/servers','POST')).status,405);assert.equal((await req('/unknown')).status,404)});
