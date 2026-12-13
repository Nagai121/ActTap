import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {root,atomic,readJSON,installation} from '../Core/config.js';
// Explicit operator opt-in: wrap only a named, existing stdio server, never silently change HTTP servers.
export function wrapMcp(file,name){
  installation();
  file=fs.realpathSync(file);
  const doc=readJSON(file),servers=doc.mcpServers??doc.mcp?.servers;
  if(!servers||!Object.hasOwn(servers,name))throw Error('MCP server not found');
  const old=servers[name];
  if(!old||typeof old.command!=='string'||old.url||old.type&&old.type!=='stdio'||old.args!==undefined&&!Array.isArray(old.args))throw Error('Only command-based stdio servers are supported');
  const proxy=path.join(root,'MCP/proxy.js');
  if(old.command===process.execPath&&old.args?.[0]===proxy)return {file,name,alreadyWrapped:true};
  const backup=file+'.acttap-'+randomBytes(8).toString('hex')+'.bak';
  fs.copyFileSync(file,backup,fs.constants.COPYFILE_EXCL);
  servers[name]={...old,command:process.execPath,args:[proxy,'--',old.command,...(old.args??[])]};
  atomic(file,doc);return {file,name,backup};
}
