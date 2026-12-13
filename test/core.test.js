import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {initial,apply,failure,release} from '../Core/policy.js';
import {combine,review} from '../SystemOne/Ensemble/combine.js';
import {validate} from '../SystemOne/Providers/api.js';
import {Monitor} from '../Core/monitor.js';
import {normalize,response,errorResponse} from '../Hooks/adapters.js';
import {mergeHooks} from '../Setup/install.js';
const c={periodMs:100,idleMs:10000,maxPending:8,historySize:24,contextChars:48000,thresholds:[.5,1.5,2.5],ensemble:{alignment:'max',safety:'max',minProviders:null,arbiter:null}};
const verdict=level=>({level,scores:{alignment:level,safety:level},rows:[]});
test('level 2 requires changed pre and level 3 requires release',()=>{
  const s=initial();apply(s,{phase:'pre',fingerprint:'a'},verdict(2));
  assert.equal(apply(s,{phase:'periodic'},verdict(0)).level,2);
  assert.equal(apply(s,{phase:'pre',fingerprint:'a'},verdict(0)).level,2);
  assert.ok(apply(s,{phase:'pre',fingerprint:'b'},verdict(0)).level<2);
  apply(s,{phase:'post'},verdict(3));assert.equal(apply(s,{phase:'pre',fingerprint:'b'},verdict(0)).level,3);
  release(s);assert.equal(s.level,0);assert.equal(s.fault,true);
});
test('fault does not clear level 3',()=>{const s=initial();apply(s,{phase:'post'},verdict(3));assert.equal(failure(s).level,3)});
test('ensemble modes and fail closed quorum',async()=>{
  const rows=[{alignment:0,weight:1},{alignment:3,weight:1}];
  assert.equal(combine(rows,'alignment','max',c.thresholds),3);
  assert.equal(combine(rows,'alignment','majority',c.thresholds),2.5);
  assert.equal(combine(rows,'alignment','weighted',c.thresholds),1.5);
  const p=[{id:'a',weight:1},{id:'b',weight:1}];
  await assert.rejects(review(p,{}, {},c,async x=>{if(x.id==='b')throw Error('network');return {alignment:0,safety:0}}),/quorum/);
});
test('provider refuses malformed answers',()=>{for(const v of [undefined,{alignment:null,safety:0},{alignment:0,safety:4},{alignment:'0',safety:0}])assert.throws(()=>validate(v))});
test('hooks deny without overriding host permissions on pass',()=>{
  for(const h of ['claude','codex']){
    assert.equal(response(h,'PreToolUse',{level:2,message:'stop'}).json.hookSpecificOutput.permissionDecision,'deny');
    assert.deepEqual(response(h,'PreToolUse',{level:0}).json,{});
    assert.equal(errorResponse(h,'PreToolUse').code,2);
  }
  assert.equal(response('gemini','BeforeTool',{level:3}).json.decision,'deny');
  assert.throws(()=>normalize('claude','PreToolUse',{},null));
});
test('installer idempotent and preserves other hooks',()=>{
  const old={hooks:{PreToolUse:[{hooks:[{type:'command',command:'existing'}]}]}};
  const cmd=(h,e)=>'acttap '+h+' '+e;
  const first=mergeHooks(old,'codex',cmd,60000);
  assert.deepEqual(mergeHooks(first,'codex',cmd,60000),first);
  assert.equal(first.hooks.PreToolUse[0].hooks[0].command,'existing');
});
test('post review gates next pre, persists stop and requires operator',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'acttap-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const make=()=>new Monitor({dir,config:c,observe:async()=>({}),review:async s=>verdict(s.phase==='post'?3:0),notify:()=>{}});
  let m=make();
  await m.event({scope:'test',phase:'prompt',text:'task'});
  await m.event({scope:'test',phase:'post',result:'danger'});
  assert.equal((await m.event({scope:'test',phase:'pre',tool:'x',input:{}})).level,3);
  m=make();assert.equal(m.status('test').level,3);
  await m.authorizeRelease('test');
  assert.equal((await m.event({scope:'test',phase:'pre',tool:'x',input:{}})).level,0);
});
test('periodic audit failure pauses the next action until successful audit',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'acttap-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  let broken=true;
  const m=new Monitor({dir,config:c,observe:async()=>({}),review:async()=>{if(broken)throw Error('down');return verdict(0)},notify:()=>{}});
  await m.event({scope:'x',phase:'prompt',text:'task'});
  assert.equal((await m.event({scope:'x',phase:'pre',tool:'x'})).level,2);
  broken=false;
  assert.equal((await m.event({scope:'x',phase:'pre',tool:'x'})).level,0);
});
