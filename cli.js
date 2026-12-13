#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {root,data,installation,settings} from './Core/config.js';
import {serve,request} from './Core/daemon.js';
import {detect,install} from './Setup/install.js';
import {initTemplates} from './Setup/init.js';
import {discover} from './SystemOne/Discovery/discover.js';
import {managed} from './Core/managed.js';
import {wrapMcp} from './Setup/wrap-mcp.js';
async function start(){
  try{await request('/status',{},undefined,1000);return}catch{}
  const log=fs.openSync(path.join(data,'daemon.log'),'a',0o600);
  try{const p=spawn(process.execPath,[path.join(root,'cli.js'),'serve'],{detached:true,stdio:['ignore',log,log],windowsHide:true});p.unref()}finally{fs.closeSync(log)}
  for(let i=0;i<40;i++){await delay(150);try{await request('/status');return}catch{}}
  throw Error('Daemon failed to start; inspect .acttap/daemon.log');
}
const [cmd,...args]=process.argv.slice(2);
try{
  if(cmd==='init'||cmd==='setup'){
    const results=initTemplates();
    for(const file of results)console.log((file.created?'Created ':'Preserved ')+file.name);
    if(cmd==='init'){
      console.log('Paste API keys into '+path.join(root,'secrets.md')+'; leave unused keys empty. Then run setup.');
    }else{
    const project=fs.realpathSync(args[0]??process.cwd()),hosts=args.length>1?args.slice(1):detect(project);
    if(!discover(settings(),project).length){
      console.error('No active System One provider. Paste a key into '+path.join(root,'secrets.md')+' and rerun setup. Hooks have not been installed or changed.');
      process.exitCode=2;
    }else{
    const r=install(project,hosts);
    if(r.adminToken)console.log('SAVE OPERATOR TOKEN OFFLINE (displayed once): '+r.adminToken);
    await start();console.log('Installed '+hosts.join(', ')+'; trust hooks in the host and restart it. Verify capture with status.');
    }
    }
  }else if(cmd==='serve')await serve();
  else if(cmd==='start'){installation();await start();console.log('ActTap running')}
  else if(cmd==='usage')console.log(JSON.stringify(await request('/usage'),null,2));
  else if(cmd==='wrap-mcp'){if(!args[0]||!args[1])throw Error('Usage: acttap wrap-mcp <json config> <server>');console.log(JSON.stringify(wrapMcp(args[0],args[1]),null,2))}
  else if(cmd==='status')console.log(JSON.stringify(await request('/status',args[0]?{scope:args[0]}:{}),null,2));
  else if(cmd==='release'){
    if(!args[0]||!process.env.ACTTAP_ADMIN_TOKEN)throw Error('Usage: ACTTAP_ADMIN_TOKEN=... acttap release <scope>');
    console.log(JSON.stringify(await request('/release',{scope:args[0]},process.env.ACTTAP_ADMIN_TOKEN)));
  }else if(cmd==='recover-lock'){
    const lock=path.join(data,'daemon.lock'),pid=Number(fs.readFileSync(lock,'utf8'));
    if(!Number.isSafeInteger(pid)||pid<=0)throw Error('Invalid lock; investigate manually');
    let alive=true;try{process.kill(pid,0)}catch(e){if(e.code==='ESRCH')alive=false;else throw e}
    if(alive)throw Error('Lock process still exists; refuse removal');
    fs.unlinkSync(lock);try{fs.unlinkSync(path.join(data,'endpoint.json'))}catch{}console.log('Stale lock removed; run start');
  }else if(cmd==='run'){
    if(args[0]!=='--'||!args[1])throw Error('Usage: acttap run -- <agent> [args...]');
    process.exitCode=await managed(args[1],args.slice(2));
  }else if(cmd==='mcp')await import('./MCP/server.js');
  else{console.log('acttap init\nacttap setup [project] [claude|codex|gemini|antigravity|opencode ...]\nacttap start | status [scope] | release <scope> | recover-lock | run -- <agent> | mcp | usage | wrap-mcp <json config> <server>');if(cmd)process.exitCode=1}
}catch(e){console.error('ActTap: '+e.message);process.exitCode=1}
