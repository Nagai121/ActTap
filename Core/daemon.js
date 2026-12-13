import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {timingSafeEqual,randomBytes} from 'node:crypto';
import {data,atomic,hash,installation,settings,questions,readJSON} from './config.js';
import {discover} from '../SystemOne/Discovery/discover.js';
import {review} from '../SystemOne/Ensemble/combine.js';
import {callProvider} from '../SystemOne/Providers/api.js';
import {Usage} from '../SystemOne/Providers/usage.js';
import {observations} from './observation.js';
import {Monitor} from './monitor.js';
export const endpointPath=path.join(data,'endpoint.json');
function equal(a,b){return typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b))}
export async function request(route,body={},admin,timeoutMs){
  const e=readJSON(endpointPath),i=installation(),c=settings();
  if(!Number.isInteger(e.port)||e.port<1||e.port>65535)throw Error('Invalid endpoint');
  const r=await fetch('http://127.0.0.1:'+e.port+route,{method:'POST',redirect:'error',headers:{authorization:'Bearer '+(admin??i.eventToken),'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(timeoutMs??c.hookTimeoutMs)});
  if(!r.ok)throw Error('ActTap daemon HTTP '+r.status);
  return r.json();
}
export async function serve(){
  const i=installation(),c=settings(),providers=discover(c,i.project),q=questions();
  if(!providers.length)throw Error('No System One providers configured');
  const dir=path.join(data,'sessions');
  const lock=path.join(data,'daemon.lock');
  let fd;
  try{fd=fs.openSync(lock,'wx',0o600)}catch{throw Error('Daemon lock exists; use status or recover-lock after verifying it is stopped')}
  fs.writeFileSync(fd,String(process.pid));fs.closeSync(fd);
  let timer,server;
  const cleanup=()=>{clearInterval(timer);try{fs.unlinkSync(endpointPath)}catch{}try{fs.unlinkSync(lock)}catch{}};
  try{
    const usage=new Usage(path.join(data,'usage.json'));
    const m=new Monitor({dir,config:c,review:s=>review(providers,s,q,c,(p,state,qs,cfg)=>callProvider(p,state,qs,cfg,fetch,(p,bytes)=>usage.reserve(p,bytes))),observe:()=>observations(i.project),notify:message=>{console.error(message);fs.appendFileSync(path.join(data,'alerts.log'),new Date().toISOString()+' '+message+'\n',{mode:0o600})}});
    server=http.createServer(async(req,res)=>{
      const send=(code,b)=>{res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(b))};
      try{
        if(req.method!=='POST')return send(405,{error:'method'});
        const route=req.url,token=(req.headers.authorization??'').replace(/^Bearer /,'');
        const admin=route==='/release';
        if(admin?!equal(hash(token),i.adminHash):!equal(token,i.eventToken))return send(403,{error:'forbidden'});
        let size=0,parts=[];
        for await(const chunk of req){size+=chunk.length;if(size>2_000_000){send(413,{error:'too large'});return}parts.push(chunk)}
        const body=JSON.parse(Buffer.concat(parts).toString()||'{}');
        if(route==='/event')return send(200,await m.event(body));
        if(route==='/status'){if(body.scope!==undefined&&(typeof body.scope!=='string'||!body.scope))return send(400,{error:'invalid scope'});return send(200,m.status(body.scope))}
        if(route==='/usage')return send(200,usage.status());
        if(route==='/release'){if(typeof body.scope!=='string'||!body.scope)return send(400,{error:'scope required'});return send(200,await m.authorizeRelease(body.scope))}
        return send(404,{error:'route'});
      }catch{if(!res.headersSent)send(503,{error:'audit unavailable'});else res.end()}
    });
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
    atomic(endpointPath,{port:server.address().port,pid:process.pid,instance:randomBytes(16).toString('hex')});
    m.recover();timer=setInterval(()=>m.tick(),Math.min(c.periodMs,1000));
    for(const sig of ['SIGTERM','SIGINT'])process.once(sig,()=>{server.close(()=>{cleanup();process.exit(0)});setTimeout(()=>{cleanup();process.exit(1)},5000).unref()});
    console.log('ActTap daemon ready');
  }catch(e){server?.close();cleanup();throw e}
}
