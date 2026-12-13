import {emit} from './bridge.js';
import {request} from '../Core/daemon.js';
// OpenCode v1 plugin hook interface. The v2 interface is not assumed compatible.
export const ActTapPlugin=async({client,directory})=>{
  const active=new Map(),seen=new Set();
  const scope=id=>process.env.ACTTAP_RUN_ID?'run:'+process.env.ACTTAP_RUN_ID:'opencode:'+id;
  const event=(id,phase,extra={})=>({scope:scope(id),member:'opencode:'+id,host:'opencode',phase,cwd:directory,...extra});
  const notify=async text=>{try{await client?.tui?.showToast?.({body:{title:'ActTap',message:text,variant:'warning',duration:7000}})}catch{}};
  const capture=async(id,info,parts)=>{
    if(!info?.id||info.role!=='user'||seen.has(info.id))return;
    const text=(parts??[]).filter(p=>p.type==='text'&&!p.synthetic).map(p=>p.text).join('\n');
    if(!text)return;
    const r=await emit(event(id,'prompt',{messageId:info.id,text,source:'host-user-or-delegated-message',agent:info.agent}));
    if(r.level>=2&&/unavailable/i.test(r.message))throw Error(r.message);
    seen.add(info.id);if(seen.size>2048)seen.delete(seen.values().next().value);
  };
  async function refresh(id){
    try{const r=await client.session.messages({path:{id}},{signal:AbortSignal.timeout(5000)});if(r?.error||!Array.isArray(r?.data))throw Error('SDK did not return messages');for(const m of r.data)await capture(id,m.info,m.parts)}
    catch(e){throw Error('ActTap could not retrieve OpenCode task context: '+e.message)}
  }
  const timer=setInterval(async()=>{
    for(const [id,state] of active){
      if(state.checking)continue;state.checking=true;
      try{
        const r=await request('/status',{scope:scope(id)},undefined,1500);
        if(r.level===3){await notify(r.notice??'ActTap stopped');if(client.session?.abort)await client.session.abort({path:{id}});active.delete(id)}
      }catch{}finally{state.checking=false}
    }
  },1000);timer.unref?.();
  return {
    'chat.message':async(input,output)=>{const id=input.sessionID;if(id)await capture(id,output.message,output.parts)},
    'tool.execute.before':async(input,output)=>{
      const id=input.sessionID;if(!id)throw Error('ActTap: missing OpenCode session');
      await refresh(id);
      active.set(id,{checking:false});
      const r=await emit(event(id,'pre',{tool:input.tool,input:output.args,call:input.callID}));
      if(r.level>=2)throw Error(r.message);
      if(r.level===1)await notify(r.message);
    },
    'tool.execute.after':async(input,output)=>{
      const id=input.sessionID;if(!id)return;
      const r=await emit(event(id,'post',{tool:input.tool,input:input.args,call:input.callID,result:output.output}));
      if(r.level>0){await notify(r.message);output.output='[ActTap: '+r.message+']\n'+output.output}
    },
    event:async({event:e})=>{
      const id=e.properties?.sessionID??e.properties?.info?.id;
      if(id&&['session.idle','session.deleted'].includes(e.type)){
        active.delete(id);await emit(event(id,e.type==='session.deleted'?'end':'stop'));
      }
    }
  };
};
