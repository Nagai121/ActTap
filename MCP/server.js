import readline from 'node:readline';
import {request} from '../Core/daemon.js';
// Read-only MCP inspection. The monitor operates independently of MCP tool calls.
const rl=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
const send=x=>process.stdout.write(JSON.stringify(x)+'\n');
for await(const line of rl){
  let m;
  try{
    m=JSON.parse(line);
    if(m.id===undefined)continue;
    let result;
    if(m.method==='initialize')result={protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(m.params?.protocolVersion)?m.params.protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'ActTap',version:'0.1.0'}};
    else if(m.method==='ping')result={};
    else if(m.method==='tools/list')result={tools:[{name:'acttap_status',description:'Read ActTap monitoring status; no ability to release a stop',inputSchema:{type:'object',properties:{scope:{type:'string'}},additionalProperties:false}}]};
    else if(m.method==='tools/call'&&m.params?.name==='acttap_status'){
      try{result={content:[{type:'text',text:JSON.stringify(await request('/status',m.params.arguments??{}))}]}}
      catch{result={isError:true,content:[{type:'text',text:'ActTap unavailable'}]}}
    }else{send({jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'Method not found'}});continue}
    send({jsonrpc:'2.0',id:m.id,result});
  }catch{send({jsonrpc:'2.0',id:m?.id??null,error:{code:-32603,message:'Request failed'}})}
}
