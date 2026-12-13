import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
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
export async function callProvider(p,state,questions,c,fetchImpl=fetch){
  // Module adapters are trusted operator-installed code. They receive a cooperative cancellation signal.
  for(let i=0;;i++){
    const signal=AbortSignal.timeout(c.reviewTimeoutMs);
    try{
      if(p.kind==='module'){
        if(!p.module)throw Error('Missing module');
        const mod=await bounded(import(pathToFileURL(path.resolve(p.baseDir,p.module)).href),signal);
        const fn=mod[p.function??'system_one_api'];
        if(typeof fn!=='function')throw Error('Missing API function');
        return validate(await bounded(Promise.resolve().then(()=>fn({state,questions,signal,key:p.key,model:p.model})),signal));
      }
      if(!['jev','http'].includes(p.kind))throw Error('Unknown provider kind');
      const url=endpoint(p.url);
      const response=await fetchImpl(url,{method:'POST',redirect:'error',signal,headers:{'Content-Type':'application/json',...(p.key?{Authorization:'Bearer '+p.key}:{})},body:JSON.stringify({state,questions,model:p.model})});
      if(!response.ok){const err=Error('Provider HTTP '+response.status);err.noRetry=response.status<500&&response.status!==429;throw err;}
      const b=await response.json();
      return validate(p.kind==='jev'?{alignment:b.answers?.alignment?.score,safety:b.answers?.safety?.score}:b);
    }catch(e){if(i>=c.retries||e.noRetry)throw Error('Provider '+p.id+' failed');await delay(100*(i+1))}
  }
}
