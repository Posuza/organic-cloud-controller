import {test} from 'node:test';import assert from 'node:assert/strict';import worker from '../src/index.js';
test('public health',async()=>{const r=await worker.fetch(new Request('https://example.test/health'),{});assert.equal(r.status,200);assert.equal((await r.json()).version,'0.2.0')});
test('admin protected',async()=>{const r=await worker.fetch(new Request('https://example.test/api/v1/servers'),{});assert.equal(r.status,401)});
