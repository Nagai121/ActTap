import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,createHash} from 'node:crypto';
export const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const data=path.join(root,'.acttap');
export const localPath=path.join(data,'installation.json');
export const readJSON=p=>JSON.parse(fs.readFileSync(p,'utf8'));
export function atomic(p,value){
  fs.mkdirSync(path.dirname(p),{recursive:true,mode:0o700});
  const tmp=p+'.'+randomBytes(8).toString('hex')+'.tmp';
  try{fs.writeFileSync(tmp,JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx'});fs.renameSync(tmp,p);}
  finally{try{fs.unlinkSync(tmp)}catch{}}
}
export const hash=x=>createHash('sha256').update(x).digest('hex');
export function settings(){
  const defaults=readJSON(path.join(root,'Config/settings.json'));
  const p=path.join(root,'Config/local.json');
  const override=fs.existsSync(p)?readJSON(p):{};
  const c={...defaults,...override,discovery:{...defaults.discovery,...override.discovery},ensemble:{...defaults.ensemble,...override.ensemble}};
  for(const k of ['periodMs','idleMs','reviewTimeoutMs','hookTimeoutMs','maxPending','historySize','contextChars'])
    if(!Number.isSafeInteger(c[k])||c[k]<=0)throw Error('Invalid '+k);
  if(!Number.isSafeInteger(c.retries)||c.retries<0||c.retries>3||c.hookTimeoutMs<=(c.reviewTimeoutMs*(c.retries+1)+300*c.retries)*(c.ensemble.arbiter?2:1)+3000)throw Error('Invalid retry/timeout budget');
  if(c.thresholds.length!==3||!c.thresholds.every((x,i)=>Number.isFinite(x)&&x>0&&x<=3&&(i===0||x>c.thresholds[i-1])))throw Error('Invalid thresholds');
  if(!Array.isArray(c.providers))throw Error('providers must be an array');
  for(const k of ['alignment','safety'])if(!['max','majority','weighted'].includes(c.ensemble[k]))throw Error('Invalid ensemble mode');
  return c;
}
export function installation(){return readJSON(localPath)}
export const questions=()=>readJSON(path.join(root,'Config/questions.json'));
