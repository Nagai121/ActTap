import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {runWizard,suggestedProject,parseHosts} from '../Setup/wizard.js';
const project=path.resolve('workspace'),dir=path.join(project,'Tools','ActTap');
function fixture(answers,results,overrides={}){
  const calls=[],opened=[],messages=[];
  return {
    calls,opened,messages,
    options:{dir,boundProject:null,resolveProject:p=>path.resolve(p),detectHosts:()=>['codex'],
      ask:async()=>answers.length?answers.shift():null,
      write:m=>messages.push(m),
      runSetup:async(p,h)=>{calls.push({p,h});return results.shift()},
      openSecrets:async p=>{opened.push(p);return true},
      ...overrides}
  };
}
test('suggests workspace outside Tools and validates multiple host names',()=>{
  assert.equal(suggestedProject(dir),project);
  assert.equal(suggestedProject(path.join(project,'ActTap')),project);
  assert.deepEqual(parseHosts('Codex, gemini codex',[]),['codex','gemini']);
  assert.equal(parseHosts('unknown',[]),null);
  assert.equal(parseHosts('',[]),null);
});
test('wizard reuses same setup after user saves credentials',async()=>{
  const t=fixture(['','','',''],[2,0]);
  assert.equal(await runWizard(t.options),0);
  assert.deepEqual(t.calls,[{p:project,h:['codex']},{p:project,h:['codex']}]);
  assert.deepEqual(t.opened,[path.join(dir,'secrets.md')]);
});
test('wizard with configured provider runs setup once and does not open editor',async()=>{
  const t=fixture(['','claude, gemini','y'],[0]);
  assert.equal(await runWizard(t.options),0);
  assert.deepEqual(t.calls,[{p:project,h:['claude','gemini']}]);assert.deepEqual(t.opened,[]);
});
test('decline and EOF do not install anything',async()=>{
  for(const answers of [['','','n'],[]]){
    const t=fixture(answers,[0]);assert.equal(await runWizard(t.options),0);assert.equal(t.calls.length,0);
  }
});
test('setup failures are not reported as success and cancellation after missing keys returns incomplete',async()=>{
  const failed=fixture(['','',''],[1]);assert.equal(await runWizard(failed.options),1);assert.equal(failed.opened.length,0);
  const cancelled=fixture(['','','','q'],[2]);assert.equal(await runWizard(cancelled.options),2);assert.equal(cancelled.calls.length,1);
});
test('bound installation rejects a different target and never changes it',async()=>{
  const t=fixture([path.resolve('other'),'','',''],[0],{boundProject:project});
  assert.equal(await runWizard(t.options),0);
  assert.deepEqual(t.calls,[{p:project,h:['codex']}]);
});
