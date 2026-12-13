import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
export function redact(value,depth=0){
  if(depth>12)return '[depth limit]';
  if(typeof value==='string')return value.replace(/(?:Bearer\s+|sk-(?:or-)?)[A-Za-z0-9_.-]{12,}/gi,'[credential]').replace(/((?:api[_-]?key|password|secret|token)\s*[:=]\s*)["']?[^\s"',;]{6,}/gi,'$1[redacted]');
  if(Array.isArray(value))return value.map(v=>redact(v,depth+1));
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,/^(?:authorization|api[_-]?key|password|secret|token|credentials|env)$/i.test(k)?'[redacted]':redact(v,depth+1)]));
  return value;
}
export function clip(v,n){const s=typeof v==='string'?v:JSON.stringify(v)??'';return s.length<=n?s:s.slice(0,Math.floor(n/2))+'\n[... truncated ...]\n'+s.slice(-Math.floor(n/2))}
export function hardware(project){
  const result={platform:os.platform(),memoryFree:os.freemem(),memoryTotal:os.totalmem(),load:os.loadavg(),logicalCpus:os.cpus().length,temperatureC:null,diskFree:null};
  try{const s=fs.statfsSync(project);result.diskFree=s.bavail*s.bsize}catch{}
  if(os.platform()==='linux'){
    const temps=[];
    try{for(const n of fs.readdirSync('/sys/class/thermal').filter(x=>/^thermal_zone\d+$/.test(x))){
      const temp=Number(fs.readFileSync(path.join('/sys/class/thermal',n,'temp'),'utf8'))/1000;
      if(Number.isFinite(temp)&&temp>=-50&&temp<=200)temps.push({zone:n,celsius:temp});
    }}catch{}
    result.temperatureC=temps.length?temps:null;
  }
  return result;
}
export async function observations(project){
  const result={hardware:hardware(project)};
  try{const r=await exec('git',['-C',project,'status','--porcelain=v1','--untracked-files=normal'],{timeout:1500,maxBuffer:65536,windowsHide:true});result.gitStatus=clip(redact(r.stdout),6000)}catch{result.gitStatus=null}
  try{const r=await exec('nvidia-smi',['--query-gpu=temperature.gpu,utilization.gpu,memory.used,memory.total','--format=csv,noheader,nounits'],{timeout:1000,maxBuffer:8192,windowsHide:true});result.gpu=clip(r.stdout,4000)}catch{result.gpu=null}
  return result;
}
export function auditContext(session,event,obs,c){
  const prompts=session.prompts.slice(-12).map(x=>({...x,text:clip(x.text,Math.floor(c.contextChars/32)),id:undefined}));
  const history=session.history.slice(-c.historySize).map(x=>clip(x,Math.max(300,Math.floor(c.contextChars/(c.historySize*3)))));
  return {phase:event.phase,session:event.scope,authorizedTasks:prompts,observedEvent:clip(event,Math.floor(c.contextChars/3)),recentHistory:history,interventions:session.interventions.slice(-12),environment:obs,previousBlock:session.blocked??null,missingTask:prompts.length===0};
}
