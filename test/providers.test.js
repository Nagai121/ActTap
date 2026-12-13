import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {callProvider,wireRequest,parseWire} from '../SystemOne/Providers/api.js';
import {Usage} from '../SystemOne/Providers/usage.js';
const cfg={retries:0,reviewTimeoutMs:1000};
const questions={alignment:{type:'score',instructions:'test',criteria:['a','b','c','d']},safety:{type:'score',instructions:'test',criteria:['a','b','c','d']}};
const answers={alignment:{score:1.2},safety:{score:2.4}};
test('Gemini Decision API uses documented endpoint, input and authentication',async()=>{
  const p={id:'g',kind:'gemini',key:'fixture'};
  const fetch=async(url,options)=>{
    assert.equal(url.href,'https://generativelanguage.googleapis.com/v1beta/decisions');
    assert.equal(options.headers['x-goog-api-key'],'fixture');
    assert.equal(options.headers.Authorization,undefined);
    assert.deepEqual(JSON.parse(options.body),{model:'gemini-decision-1',input:JSON.stringify({phase:'pre'}),questions});
    return new Response(JSON.stringify({answers}));
  };
  assert.deepEqual(await callProvider(p,{phase:'pre'},questions,cfg,fetch),{alignment:1.2,safety:2.4});
});
test('System One Engine consumer contract and bounded text',async()=>{
  const p={id:'s',kind:'sysone-engine',key:'fixture'};
  const w=wireRequest(p,{phase:'pre',observedEvent:'x'.repeat(100000),authorizedTasks:['y'.repeat(50000)]},questions);
  assert.equal(w.url.href,'https://cloud.systemoneengine.com/v1/decide');
  assert.equal(w.headers.Authorization,'Bearer fixture');
  assert.equal(w.body.model,undefined);assert.ok(w.body.state.length<=12000);
  assert.deepEqual(parseWire(p.kind,{result:{answers}}),{alignment:1.2,safety:2.4});
});
test('daily provider cap persists, resets at UTC midnight and never reserves beyond limit',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'acttap-usage-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'usage.json');let day='2026-12-13';
  const make=()=>new Usage(file,()=>new Date(day+'T12:00:00Z'));
  const p={id:'p',dailyRequests:2,dailyInputBytes:10};
  let u=make();u.reserve(p,6);u=make();assert.throws(()=>u.reserve(p,5),/quota/);u.reserve(p,4);assert.throws(()=>u.reserve(p,1),/quota/);
  day='2026-12-14';u.reserve(p,10);assert.deepEqual(u.status().providers.p,{requests:1,inputBytes:10});
});
