import fs from 'node:fs';
import path from 'node:path';
import {atomic,readJSON,hash} from './config.js';
import {redact,clip,auditContext} from './observation.js';
import {apply,initial,failure,release} from './policy.js';
export class Monitor{
  constructor({dir,config,review,observe,notify=console.error}){
    this.dir=dir;this.c=config;this.review=review;this.observe=observe;this.notify=notify;this.sessions=new Map();this.queues=new Map();
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    for(const name of fs.readdirSync(dir).filter(n=>/^[a-f0-9]{64}\.json$/.test(n))){
      const {scope,state}=readJSON(path.join(dir,name));this.sessions.set(scope,state);
    }
  }
  get(scope){if(!this.sessions.has(scope))this.sessions.set(scope,initial());return this.sessions.get(scope)}
  save(scope){atomic(path.join(this.dir,hash(scope)+'.json'),{scope,state:this.get(scope)})}
  log(scope,item){fs.appendFileSync(path.join(this.dir,hash(scope)+'.jsonl'),JSON.stringify({at:Date.now(),...item})+'\n',{mode:0o600})}
  serial(scope,fn){
    const prev=this.queues.get(scope)??Promise.resolve();
    const next=prev.catch(()=>{}).then(fn);
    this.queues.set(scope,next);
    next.finally(()=>{if(this.queues.get(scope)===next)this.queues.delete(scope)}).catch(()=>{});
    return next;
  }
  normalize(raw){
    if(!raw||typeof raw.scope!=='string'||!raw.scope||raw.scope.length>500||!['start','prompt','pre','post','stop','end','periodic','message'].includes(raw.phase))throw Error('Invalid event');
    const e=redact(raw);
    e.fingerprint=raw.phase==='pre'?hash(JSON.stringify([raw.tool,raw.input])):null;
    // Never retain unbounded raw output or credentials in the journal.
    for(const key of Object.keys(e))if(!['scope','phase','fingerprint','at'].includes(key)&&JSON.stringify(e[key])?.length>this.c.contextChars)e[key]=clip(e[key],this.c.contextChars);
    return e;
  }
  capture(s,e){
    s.lastSeen=Date.now();
    if(e.phase==='start'||e.phase==='prompt'||e.phase==='pre'||e.phase==='message')s.active=true;
    if(e.phase==='stop'||e.phase==='end')s.active=false;
    if(e.phase==='prompt'||e.phase==='message')s.prompts.push({source:e.source??'unknown',text:e.text??'',agent:e.agent});
    s.prompts=s.prompts.slice(-64);
    s.history.push(e);s.history=s.history.slice(-this.c.historySize);
  }
  async audit(scope,e){
    const s=this.get(scope);
    if(s.level===3)return {level:3,message:s.notice??'Human release required'};
    let r;
    try{
      const verdict=await this.review(auditContext(s,e,await this.observe(),this.c));
      r=apply(s,e,verdict);
      this.log(scope,{type:'verdict',phase:e.phase,verdict,result:r});
    }catch{
      r=failure(s);this.notify('ActTap audit unavailable: '+scope);
      this.log(scope,{type:'fault',phase:e.phase});
    }
    this.save(scope);
    if(r.level===3)this.notify('ActTap STOP: '+scope+' '+r.message);
    return r;
  }
  async event(raw){
    const e=this.normalize(raw),scope=e.scope,s=this.get(scope);
    if(e.phase==='post'){
      if(s.pending.length>=this.c.maxPending){const r=failure(s);this.save(scope);return r}
      s.pending.push(e);this.save(scope);
      this.serial(scope,async()=>{try{this.capture(s,e);this.log(scope,{type:'event',event:e});await this.audit(scope,e)}finally{s.pending.shift();this.save(scope)}}).catch(err=>{failure(s);this.notify('ActTap post-audit persistence error: '+scope);try{this.save(scope)}catch{}});
      return {level:s.level===3?3:s.level===2||s.fault?2:0,message:s.notice??'Post-audit queued'};
    }
    return this.serial(scope,async()=>{
      this.capture(s,e);this.log(scope,{type:'event',event:e});this.save(scope);
      if(s.level===3)return {level:3,message:s.notice??'Human release required'};
      if(e.phase==='pre'||e.phase==='stop'||e.phase==='periodic')return this.audit(scope,e);
      return {level:s.level===2||s.fault?2:0,message:s.notice??''};
    });
  }
  recover(){
    for(const [scope,s] of this.sessions)if(s.pending.length){
      for(const e of [...s.pending])this.serial(scope,async()=>{this.capture(s,e);await this.audit(scope,e);s.pending.shift();this.save(scope)}).catch(()=>{failure(s);try{this.save(scope)}catch{}});
    }
  }
  tick(now=Date.now()){
    for(const [scope,s] of this.sessions)if(s.active&&!this.queues.has(scope)&&now-s.lastSeen<this.c.idleMs&&now-s.lastReview>=this.c.periodMs)
      this.serial(scope,()=>this.audit(scope,{scope,phase:'periodic',at:now})).catch(()=>{failure(s);try{this.save(scope)}catch{}});
  }
  status(scope){const view=s=>({level:s.level,fault:s.fault,active:s.active,notice:s.notice,pending:s.pending.length,lastReview:s.lastReview});return scope?view(this.get(scope)):Object.fromEntries([...this.sessions].map(([k,v])=>[k,view(v)]))}
  authorizeRelease(scope){return this.serial(scope,()=>{const s=this.get(scope);release(s);this.log(scope,{type:'operator-release'});this.save(scope);return this.status(scope)})}
}
