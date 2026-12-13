import fs from 'node:fs';
import path from 'node:path';
import {root} from '../Core/config.js';

const localTemplate={
  providers:[
    {id:'jev',kind:'jev',url:'https://api.typesafe.ai/v1/systemone',model:'jev-latest',secret:'jev',enabled:'auto',weight:1},
    {id:'jev-cloud',kind:'sysone-engine',url:'https://cloud.systemoneengine.com/v1/decide',secret:'jev_cloud',enabled:'auto',weight:1},
    {id:'gemini-decision',kind:'gemini',model:'gemini-decision-1',secret:'gemini',enabled:'auto',weight:1}
  ],
  ensemble:{alignment:'max',safety:'max',minProviders:null,arbiter:null}
};
const secretTemplate={jev:'',jev_cloud:'',gemini:''};

function createOnly(file,value){
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  let fd;
  try{fd=fs.openSync(file,'wx',0o600)}
  catch(e){if(e.code==='EEXIST')return false;throw e}
  try{fs.writeFileSync(fd,JSON.stringify(value,null,2)+'\n','utf8')}
  catch(e){fs.closeSync(fd);try{fs.unlinkSync(file)}catch{};throw e}
  fs.closeSync(fd);
  return true;
}

export function initTemplates(dir=root){
  const files=[['secrets.md',secretTemplate],['Config/local.json',localTemplate]];
  return files.map(([name,value])=>({name,created:createOnly(path.join(dir,name),value)}));
}
