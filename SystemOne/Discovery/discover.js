import fs from 'node:fs';
import path from 'node:path';
import {root} from '../../Core/config.js';
function document(p){
  const s=fs.readFileSync(p,'utf8').trim();
  const m=s.match(/(?:^|\n)\x60\x60\x60json\s*\n([\s\S]*?)\n\x60\x60\x60(?:\n|$)/);
  try{return JSON.parse(m?m[1]:s)}catch{throw Error('Invalid JSON in '+path.basename(p)+'; check the local file without sharing its contents')}
}
export function discover(config,project){
  const d=config.discovery;
  let providers=[...config.providers];
  // Search only the installation and explicitly chosen project, never arbitrary descendants or tool output.
  let secrets={};
  const secretFile=path.resolve(root,d.secrets);
  if(fs.existsSync(secretFile))secrets=document(secretFile);
  if(d.enabled){
    const found=[];
    for(const dir of new Set([root,project]))
      for(const name of d.files){
        const p=path.resolve(dir,name);
        if(fs.existsSync(p))found.push(p);
      }
    if(found.length>1)throw Error('Multiple API descriptors; select one in Config/local.json');
    if(found.length===1){
      const p=found[0], doc=document(p);
      const entries=Array.isArray(doc.providers)?doc.providers:[doc];
      for(const entry of entries)providers.push({...entry,function:entry.function??d.function,baseDir:path.dirname(p)});
    }
  }
  const credential=p=>{
    const value=p.keyEnv?process.env[p.keyEnv]:p.secret&&Object.hasOwn(secrets,p.secret)?secrets[p.secret]:p.secret?undefined:p.kind==='gemini'?process.env.GEMINI_API_KEY:p.kind==='sysone-engine'?process.env.SYSONE_TOKEN:undefined;
    if(value===undefined||value===null||value==='')return undefined;
    if(typeof value!=='string')throw Error('Invalid credential type for '+p.id);
    return value.trim()||undefined;
  };
  if(!secrets||typeof secrets!=='object'||Array.isArray(secrets))throw Error('secrets file must contain a JSON object');
  providers=providers.filter(p=>{
    if(!p||typeof p!=='object'||Array.isArray(p))throw Error('Invalid provider descriptor');
    if(p.enabled===false)return false;
    if(p.enabled==='auto'){
      if(!p.secret&&!p.keyEnv)throw Error('Auto provider requires a named credential');
      return Boolean(credential(p));
    }
    if(p.enabled!==undefined&&p.enabled!==true)throw Error('Invalid provider enabled setting');
    return true;
  });
  if(!providers.length&&process.env.JEV_BASE_URL)providers.push({id:'jev-local',kind:'jev',url:process.env.JEV_BASE_URL.replace(/\/+$/,'')+'/v1/systemone',model:process.env.JEV_MODEL??'jev-latest',keyEnv:'JEV_BASE_API_KEY',optionalKey:true});
  if(!providers.length&&process.env.JEV_API_KEY)providers.push({id:'jev',kind:'jev',url:'https://api.typesafe.ai/v1/systemone',model:'jev-latest',keyEnv:'JEV_API_KEY'});
  const ids=new Set();
  return providers.map(p=>{
    if(typeof p.id!=='string'||!p.id||ids.has(p.id))throw Error('Provider IDs must be unique');
    ids.add(p.id);
    const weight=p.weight??1;
    if(!Number.isFinite(weight)||weight<=0)throw Error('Invalid provider weight');
    for(const limit of ['dailyRequests','dailyInputBytes'])if(p[limit]!==undefined&&(!Number.isSafeInteger(p[limit])||p[limit]<1))throw Error('Invalid '+limit+' for '+p.id);
    const key=credential(p);
    if((p.keyEnv||p.secret||['gemini','sysone-engine'].includes(p.kind))&&!key&&!p.optionalKey)throw Error('Missing credential for '+p.id);
    return {...p,weight,key,baseDir:p.baseDir??root};
  });
}
