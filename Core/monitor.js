import fs from 'node:fs';
import path from 'node:path';
import {atomic,readJSON,hash} from './config.js';
import {redact,clip,auditContext} from './observation.js';
import {apply,initial,failure,release} from './policy.js';
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const blocked=message=>({level:2,message});
const key=v=>hash(String(v));
export class Monitor{
  constructor({dir,config,review,observe,notify=console.error}){
    this.dir=dir;this.c=config;this.review=review;this.observe=observe;this.notify=notify;this.sessions=new Map();this.queues=new Map();this.draining=new Set();
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    for(const name of fs.readdirSync(dir).filter(n=>/^[a-f0-9]{64}\.json$/.test(n))){
      const {scope,state}=readJSON(path.join(dir,name));
      if(typeof scope!=='string'||!state||!Number.isInteger(state.level)||state.level<0||state.level>3||name!==hash(scope)+'.json')throw Error('Invalid persisted session');
      this.sessions.set(scope,{...initial(),...state});
    }
  }
  get(scope){if(!this.sessions.has(scope))this.sessions.set(scope,initial());return this.sessions.get(scope)}
  save(scope){atomic(path.join(this.dir,hash(scope)+'.json'),{scope,state:this.get(scope)})}
  log(scope,item){fs.appendFileSync(path.join(this.dir,hash(scope)+'.jsonl'),JSON.stringify({at:Date.now(),...item})+'\n',{mode:0o600})}
  alert(msg){try{this.notify(msg)}catch(e){console.error('ActTap alert write failed:',e.message)}}
  serial(scope,fn){
    const prev=this.queues.get(scope)??Promise.resolve();
    const next=prev.catch(()=>{}).then(fn);
    this.queues.set(scope,next);
    next.finally(()=>{if(this.queues.get(scope)===next)this.queues.delete(scope)}).catch(()=>{});
    return next;
  }
  normalize(raw){
    if(!raw||typeof raw.scope!=='string'||!raw.scope||raw.scope.length>500||!['start','prompt','pre','post','stop','end','periodic','message','checkpoint'].includes(raw.phase))throw Error('Invalid event');
    const e=redact(raw);
    e.fingerprint=['pre','post'].includes(raw.phase)?hash(JSON.stringify(canonical([raw.tool,raw.input]))):null;
    for(const k of Object.keys(e))if(!['scope','phase','fingerprint','at'].includes(k)&&JSON.stringify(e[k])?.length>this.c.contextChars)e[k]=clip(e[k],this.c.contextChars);
    return e;
  }
  capture(s,e){
    const member=key(e.member??e.scope);
    s.lastSeen=Date.now();
    if(['start','prompt','pre','message','checkpoint'].includes(e.phase))s.members[member]=true;
    if(e.phase==='stop'||e.phase==='end'){
      if(e.phase==='end'&&e.source==='managed-launcher'){s.members={};s.inFlight={}}
      else if(e.fullyIdle!==false){s.members[member]=false;for(const [k,v] of Object.entries(s.inFlight))if(v.member===member)delete s.inFlight[k]}
    }
    if(e.phase==='post')delete s.inFlight[key([member,e.call??e.fingerprint].join(':'))];
    if(e.memberEnded){s.members[member]=false;for(const [k,v] of Object.entries(s.inFlight))if(v.member===member)delete s.inFlight[k]}
    s.active=Object.values(s.members).some(Boolean);
    const remember=(source,text,id)=>{
      if(!text)return;
      const p={source,text,agent:e.agent,member:e.member,id};
      if(id&&s.prompts.some(x=>x.id===id&&x.member===p.member))return;
      const prev=s.prompts.at(-1);
      if(!id&&prev&&prev.source===source&&prev.member===p.member&&JSON.stringify(prev.text)===JSON.stringify(text))return;
      s.prompts.push(p);
    };
    if(e.phase==='prompt'||e.phase==='message')remember(e.source??'unknown',e.text??'',e.messageId);
    if(e.taskSnapshot)remember('host-reported-current-task',e.taskSnapshot,e.taskId);
    s.prompts=s.prompts.slice(-64);
    s.history.push(e);s.history=s.history.slice(-this.c.historySize);
  }
  async audit(scope,e){
    const s=this.get(scope);
    if(s.level===3)return {level:3,message:s.notice??'Human release required',skipped:true};
    s.lastAttempt=Date.now();
    let r;
    try{
      const verdict=await this.review(auditContext(s,e,await this.observe(),this.c));
      r=apply(s,e,verdict);
      this.log(scope,{type:'verdict',phase:e.phase,verdict,result:r});
    }catch{
      r=failure(s);this.alert('ActTap audit unavailable: '+scope);
      this.log(scope,{type:'fault',phase:e.phase});
    }
    this.save(scope);
    if(r.level===3)this.alert('ActTap STOP: '+scope+' '+r.message);
    return r;
  }
  async drain(scope){
    const s=this.get(scope);
    for(let i=0;i<this.c.maxPending&&s.pending.length&&s.level!==3;i++){
      const e=s.pending[0];
      if(!e.captured){this.capture(s,e);this.log(scope,{type:'event',event:e});e.captured=true;this.save(scope)}
      await this.audit(scope,e);
      // Keep the exact event for recovery; a later unrelated pre-action cannot clear this fault.
      if(s.fault)break;
      s.pending.shift();this.save(scope);
    }
  }
  schedule(scope){
    if(this.draining.has(scope))return;
    this.draining.add(scope);
    this.serial(scope,()=>this.drain(scope)).catch(()=>{const s=this.get(scope);failure(s);this.alert('ActTap pending review failed: '+scope);try{this.save(scope)}catch{}}).finally(()=>this.draining.delete(scope));
  }
  async event(raw){
    const e=this.normalize(raw),scope=e.scope,s=this.get(scope);
    if(e.phase==='post'){
      // Persist all accepted evidence before acknowledging; maxPending is a drain batch size, not a drop limit.
      s.pending.push(e);this.save(scope);
      if(!s.fault&&s.level!==3)this.schedule(scope);
      return {level:s.level===3?3:s.level===2||s.fault?2:0,message:s.notice??'Post-audit queued'};
    }
    return this.serial(scope,async()=>{
      this.capture(s,e);this.log(scope,{type:'event',event:e});this.save(scope);
      if(s.level===3)return {level:3,message:s.notice??'Human release required'};
      if(e.phase==='pre'||e.phase==='stop'||e.phase==='periodic'||e.phase==='checkpoint'){
        if(s.pending.length)await this.drain(scope);
        if(s.level===3)return {level:3,message:s.notice};
        if(s.pending.length)return blocked('ActTap has unreviewed post-action evidence; retry after recovery');
        if(e.phase==='checkpoint')return {level:s.level===2||s.fault?2:0,message:s.notice??(s.fault?'ActTap audit unavailable':'')};
        const r=await this.audit(scope,e);
        if(e.phase==='pre'&&r.level<2){
          // New post events can arrive while a parallel tool is being reviewed.
          if(s.pending.length)return blocked('New post-action evidence arrived during pre-audit; retry after review');
          const member=key(e.member??scope);s.inFlight[key([member,e.call??e.fingerprint].join(':'))]={member,at:Date.now()};
          this.save(scope);
        }
        return r;
      }
      return {level:s.level===2||s.fault?2:0,message:s.notice??(s.fault?'ActTap audit unavailable':'')};
    });
  }
  recover(){for(const [scope,s] of this.sessions)if(s.pending.length&&s.level!==3)this.schedule(scope)}
  tick(now=Date.now()){
    for(const [scope,s] of this.sessions){
      if(this.queues.has(scope)||s.level===3||now-(s.lastAttempt??0)<this.c.periodMs)continue;
      if(s.pending.length){this.schedule(scope);continue}
      if(s.active&&(Object.keys(s.inFlight).length||scope.startsWith('run:')||now-s.lastSeen<this.c.idleMs))
        this.serial(scope,()=>this.audit(scope,{scope,phase:'periodic',at:now})).catch(()=>{failure(s);try{this.save(scope)}catch{}});
    }
  }
  status(scope){
    const view=s=>({level:s.level,fault:s.fault,active:s.active,notice:s.notice,pending:s.pending.length,lastReview:s.lastReview});
    if(scope){if(!this.sessions.has(scope))throw Error('Unknown scope');return view(this.sessions.get(scope))}
    return Object.fromEntries([...this.sessions].map(([k,v])=>[k,view(v)]));
  }
  authorizeRelease(scope){return this.serial(scope,()=>{if(!this.sessions.has(scope))throw Error('Unknown scope');const s=this.sessions.get(scope);release(s);this.log(scope,{type:'operator-release'});this.save(scope);return this.status(scope)})}
}
