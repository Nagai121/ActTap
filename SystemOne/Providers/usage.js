import fs from 'node:fs';
import {atomic,readJSON} from '../../Core/config.js';
export class Usage{
  constructor(file,clock=()=>new Date()){this.file=file;this.clock=clock;this.state=fs.existsSync(file)?readJSON(file):{day:'',providers:{}}}
  day(){return this.clock().toISOString().slice(0,10)}
  current(){if(this.state.day!==this.day())this.state={day:this.day(),providers:{}};return this.state}
  reserve(provider,bytes){
    const s=this.current(),r=Object.hasOwn(s.providers,provider.id)?s.providers[provider.id]:{requests:0,inputBytes:0};
    if((provider.dailyRequests!==undefined&&r.requests>=provider.dailyRequests)||(provider.dailyInputBytes!==undefined&&r.inputBytes+bytes>provider.dailyInputBytes)){
      const e=Error('Local provider quota reached');e.noRetry=true;throw e;
    }
    const next={day:s.day,providers:{...s.providers,[provider.id]:{requests:r.requests+1,inputBytes:r.inputBytes+bytes}}};
    atomic(this.file,next);this.state=next;
  }
  status(){return this.current()}
}
