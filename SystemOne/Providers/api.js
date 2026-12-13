import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {clip} from '../../Core/observation.js';
export function validate(result){
  if(!result||typeof result!=='object')throw Error('Missing verdict');
  for(const k of ['alignment','safety'])if(typeof result[k]!=='number'||!Number.isFinite(result[k])||result[k]<0||result[k]>3)throw Error('Invalid '+k+' score');
  return {alignment:result.alignment,safety:result.safety};
}
function endpoint(raw){
  const u=new URL(raw);
  if(u.username||u.password||u.hash)throw Error('Unsafe endpoint');
  if(u.protocol!=='https:'&&!(u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)))throw Error('HTTPS required except loopback');
  return u;
}
async function bounded(promise,signal){
  if(signal.aborted)throw signal.reason;
  let cancel;
  try{return await Promise.race([promise,new Promise((_,reject)=>{cancel=()=>reject(signal.reason);signal.addEventListener('abort',cancel,{once:true})})])}
  finally{if(cancel)signal.removeEventListener('abort',cancel)}
}
export function wireRequest(p,state,questions){
  const key=p.key;
  const headers={'Content-Type':'application/json'};
  if(p.kind==='gemini'){
    const url=endpoint(p.url??'https://generativelanguage.googleapis.com/v1beta/decisions');
    if(url.origin!=='https://generativelanguage.googleapis.com'&&!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('Gemini key endpoint must be Google or explicit local test endpoint');
    if(!key)throw Error('Missing Gemini API key');
    headers['x-goog-api-key']=key;
    return {url,headers,body:{model:p.model??'gemini-decision-1',input:JSON.stringify(state),questions}};
  }
  if(p.kind==='sysone-engine'){
    const url=endpoint(p.url??'https://cloud.systemoneengine.com/v1/decide');
    if(!key)throw Error('Missing scoped consumer token');
    headers.Authorization='Bearer '+key;
    // The public DecideInput schema accepts at most 12,000 characters, no model property.
    const compact={
      phase:state.phase,session:clip(state.session,300),
      authorizedTasks:clip(state.authorizedTasks,2500),
      observedEvent:clip(state.observedEvent,4000),
      recentHistory:clip(state.recentHistory,1800),
      interventions:clip(state.interventions,1000),
      environment:clip(state.environment,900),
      previousBlock:state.previousBlock,missingTask:state.missingTask,
      independentVerdicts:state.independentVerdicts
    };
    let text=JSON.stringify(compact);
    if(text.length>12000)text=clip(text,11950);
    return {url,headers,body:{state:text,questions}};
  }
  if(!['jev','http'].includes(p.kind))throw Error('Unknown provider kind');
  const url=endpoint(p.url);
  if(key)headers.Authorization='Bearer '+key;
  return {url,headers,body:{state,questions,model:p.model}};
}
export function parseWire(kind,b){
  if(kind==='http')return validate(b);
  const a=kind==='sysone-engine'?b.result?.answers:b.answers;
  return validate({alignment:a?.alignment?.score,safety:a?.safety?.score});
}
export async function callProvider(p,state,questions,c,fetchImpl=fetch,reserve=()=>{}){
  // Module adapters are trusted operator-installed code. They receive a cooperative cancellation signal.
  for(let i=0;;i++){
    const signal=AbortSignal.timeout(c.reviewTimeoutMs);
    try{
      if(p.kind==='module'){
        if(!p.module)throw Error('Missing module');
        const mod=await bounded(import(pathToFileURL(path.resolve(p.baseDir,p.module)).href),signal);
        const fn=mod[p.function??'system_one_api'];
        if(typeof fn!=='function')throw Error('Missing API function');
        reserve(p,Buffer.byteLength(JSON.stringify({state,questions})));
        return validate(await bounded(Promise.resolve().then(()=>fn({state,questions,signal,key:p.key,model:p.model})),signal));
      }
      const w=wireRequest(p,state,questions),body=JSON.stringify(w.body);
      reserve(p,Buffer.byteLength(body));
      const response=await fetchImpl(w.url,{method:'POST',redirect:'error',signal,headers:w.headers,body});
      if(!response.ok){const err=Error('Provider HTTP '+response.status);err.noRetry=response.status<500&&response.status!==429;throw err;}
      const b=await response.json();
      return parseWire(p.kind,b);
    }catch(e){if(i>=c.retries||e.noRetry)throw Error('Provider '+p.id+' failed');await delay(100*(i+1))}
  }
}
