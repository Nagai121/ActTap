import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {root,data,atomic,readJSON,hash,localPath,settings} from '../Core/config.js';
import {discover} from '../SystemOne/Discovery/discover.js';
const specs={
  claude:{file:'.claude/settings.json',events:['SessionStart','UserPromptSubmit','PreToolUse','PostToolUse','PostToolUseFailure','Stop','SessionEnd','SubagentStart','SubagentStop']},
  codex:{file:'.codex/hooks.json',events:['SessionStart','UserPromptSubmit','PreToolUse','PostToolUse','Stop','SubagentStart','SubagentStop']},
  gemini:{file:'.gemini/settings.json',events:['SessionStart','BeforeAgent','BeforeTool','AfterTool','AfterAgent','SessionEnd']}
};
function quote(s){if(/[\r\n\0]/.test(s))throw Error('Unsafe path');if(process.platform==='win32'){if(/[%!^&|<>"]/.test(s))throw Error('Unsupported shell metacharacter in path');return '"'+s+'"'}return "'"+s.replace(/'/g,"'\\''")+"'";}
export function mergeHooks(existing,host,command,timeout){
  const spec=specs[host];if(!spec)throw Error('Unknown hook host');
  if(existing.hooks!==undefined&&(!existing.hooks||typeof existing.hooks!=='object'||Array.isArray(existing.hooks)))throw Error('Existing hooks are not an object');
  const out={...existing,hooks:{...existing.hooks}};
  for(const event of spec.events){
    const groups=out.hooks[event]??[];
    if(!Array.isArray(groups))throw Error('Invalid hook groups for '+event);
    const cmd=command(host,event);
    const duplicate=groups.some(g=>g.hooks?.some(h=>h.command===cmd));
    if(!duplicate){
      const hook={type:'command',command:cmd,timeout:host==='gemini'?timeout:Math.ceil(timeout/1000),...(host==='gemini'?{name:'acttap-'+event}:{})};
      // An omitted matcher applies to all events. Explicit regexp for Gemini tools.
      out.hooks[event]=[...groups,{...((host==='gemini'&&['BeforeTool','AfterTool'].includes(event))?{matcher:'.*'}:{}),hooks:[hook]}];
    }
  }
  return out;
}
export function detect(project){
  return Object.entries(specs).filter(([,v])=>fs.existsSync(path.dirname(path.join(project,v.file)))).map(([k])=>k);
}
export function install(project,hosts){
  project=fs.realpathSync(project);
  const c=settings(),providers=discover(c,project);
  if(!providers.length)throw Error('Configure at least one System One provider before installing hooks');
  if(!hosts.length)throw Error('No supported host detected; select claude, codex, or gemini explicitly');
  if(hosts.some(h=>!specs[h]))throw Error('Unsupported automatic host; use Hooks/bridge.js');
  const old=fs.existsSync(localPath)?readJSON(localPath):null;
  if(old&&old.project!==project)throw Error('This ActTap copy is already bound to another project');
  const admin=old?null:randomBytes(32).toString('hex');
  fs.mkdirSync(data,{recursive:true,mode:0o700});
  const token=old?.eventToken??randomBytes(32).toString('hex');
  const updates=[];
  for(const host of new Set(hosts)){
    const file=path.join(project,specs[host].file),exists=fs.existsSync(file);
    const doc=exists?readJSON(file):{};
    const next=mergeHooks(doc,host,(h,e)=>[process.execPath,path.join(root,'Hooks/hook.js'),h,e].map(quote).join(' '),c.hookTimeoutMs+5000);
    updates.push({file,doc,next,exists});
  }
  atomic(localPath,{project,eventToken:token,adminHash:old?.adminHash??hash(admin),hosts:[...new Set([...(old?.hosts??[]),...hosts])]});
  for(const u of updates){
    if(u.exists){const backup=u.file+'.acttap-'+Date.now()+'.bak';fs.copyFileSync(u.file,backup,fs.constants.COPYFILE_EXCL)}
    atomic(u.file,u.next);
  }
  return {project,hosts,adminToken:admin};
}
