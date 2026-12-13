import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import readline from 'node:readline';
import {emit} from '../Hooks/bridge.js';
const args=process.argv.slice(2);
if(args[0]!=='--'||!args[1])throw Error('Usage: node MCP/proxy.js -- <stdio server> [args...]');
const scope=process.env.ACTTAP_RUN_ID?'run:'+process.env.ACTTAP_RUN_ID:process.env.ACTTAP_SCOPE??'mcp:'+randomUUID();
const member='mcp:'+randomUUID();
const event=(phase,fields={})=>({scope,member,phase,host:'mcp-proxy',source:'transport',...fields});
const env={...process.env};delete env.ACTTAP_ADMIN_TOKEN;
const child=spawn(args[1],args.slice(2),{stdio:['pipe','pipe','inherit'],env,windowsHide:true});
const incoming=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
const outgoing=readline.createInterface({input:child.stdout,crlfDelay:Infinity});
const pending=new Map();
const key=id=>JSON.stringify(id);
const send=m=>process.stdout.write(JSON.stringify(m)+'\n');
const forward=m=>child.stdin.write(JSON.stringify(m)+'\n');
const fail=(id,message)=>send({jsonrpc:'2.0',id,error:{code:-32001,message}});
let closed=false;
function shutdown(){if(closed)return;closed=true;incoming.close();outgoing.close();child.stdin.end();if(child.exitCode===null&&!child.killed)child.kill()}
child.on('error',e=>{console.error('ActTap MCP server launch failed:',e.message);process.exitCode=1;shutdown()});
child.on('exit',(code)=>{for(const p of pending.values())fail(p.id,'MCP server exited');pending.clear();process.exitCode=code??1;shutdown()});
child.stdin.on('error',()=>shutdown());
process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);
const read=async()=>{
  for await(const line of incoming){
    let m;try{m=JSON.parse(line)}catch{fail(null,'Invalid JSON');continue}
    if(!m||typeof m!=='object'||Array.isArray(m)){fail(null,'Unsupported MCP message');continue}
    if(m.method==='tools/call'){
      if(m.id===undefined||typeof m.params?.name!=='string'){fail(m.id??null,'Invalid tool call');continue}
      const call=key(m.id);
      if(pending.has(call)){fail(m.id,'Duplicate request ID');continue}
      const action={tool:m.params.name,input:m.params.arguments??{},call};
      const r=await emit(event('pre',action));
      if(r.level>=2){fail(m.id,r.message);continue}
      pending.set(call,{id:m.id,...action});
      if(r.level===1)console.error(r.message);
    }
    if(!closed)forward(m);
  }
  child.stdin.end();
};
const write=async()=>{
  for await(const line of outgoing){
    let m;try{m=JSON.parse(line)}catch{console.error('Invalid JSON from MCP server');shutdown();break}
    if(m&&m.id!==undefined&&!m.method){
      const p=pending.get(key(m.id));
      if(p){
        pending.delete(key(m.id));
        const r=await emit(event('post',{tool:p.tool,input:p.input,call:p.call,result:m.result,error:m.error}));
        if(r.level>0)console.error(r.message);
      }
    }
    send(m);
  }
};
try{await Promise.all([read(),write()])}
finally{try{await emit(event('end'))}catch{}shutdown()}
