import {hash} from '../Core/config.js';
const phaseMap={SessionStart:'start',UserPromptSubmit:'prompt',PreToolUse:'pre',PostToolUse:'post',PostToolUseFailure:'post',Stop:'stop',SessionEnd:'end',SubagentStart:'message',SubagentStop:'post',BeforeAgent:'prompt',BeforeTool:'pre',AfterTool:'post',AfterAgent:'stop',PreInvocation:'checkpoint',PostInvocation:'checkpoint'};
export function normalize(host,event,p,runId=process.env.ACTTAP_RUN_ID){
  const phase=phaseMap[event];if(typeof phase!=='string')throw Error('Unsupported hook event '+event);
  const id=p.session_id??p.sessionID??p.sessionId??p.conversation_id??p.conversationId;
  if(!runId&&!id)throw Error('Missing host session identity');
  const member=host+':'+(p.agent_id??p.agentId??id??'managed');
  return {scope:runId?'run:'+runId:host+':'+(p.rootConversationId??id),member,phase,host,agent:p.agent_id??p.agent_type??p.agentId,source:phase==='prompt'?'human-or-host-submitted':phase==='message'?'parent-agent':'host',text:p.prompt??p.prompt_text??p.message??p.task??p.description??'',taskSnapshot:p.lastUserInput,taskId:typeof p.lastUserInput==='string'?hash(String(p.conversationId)+':'+p.lastUserInput):undefined,tool:p.tool_name??p.toolName??p.toolCall?.name,input:p.tool_input??p.toolInput??p.toolCall?.args,result:p.tool_response??p.tool_output??p.toolResponse??p.last_assistant_message??p.prompt_response??p.result??p.response,error:p.error,cwd:p.cwd,turn:p.turn_id,call:p.tool_use_id??p.call_id??p.toolCall?.id,fullyIdle:p.fullyIdle,memberEnded:event==='SubagentStop',at:Date.now()};
}
export function response(host,event,verdict){
  const {level,message}=verdict;
  if(!Number.isInteger(level)||level<0||level>3)throw Error('Bad daemon response');
  const text=message||'ActTap intervention';
  if(host==='antigravity'){
    if(event==='PreToolUse')return {json:{decision:level>=2?'deny':'allow',...(level?{reason:text}:{})},code:0};
    if(['PreInvocation','PostInvocation'].includes(event)){
      if(level===3||/unavailable|unreviewed/i.test(text)&&level>=2)return {json:{terminationBehavior:'terminate',injectSteps:[{errorMessage:{userMessage:text}}]},code:0};
      return {json:level?{injectSteps:[{systemMessage:{systemMessage:text}}]}:{},code:0};
    }
    return {json:{},code:0};
  }
  if(level===0)return {json:{},code:0};
  if(host==='gemini'){
    if(level===3)return {json:{continue:false,stopReason:text,reason:text,systemMessage:text,...(event==='BeforeTool'?{decision:'deny'}:{})},code:0};
    if(event==='BeforeTool')return {json:level>=2?{decision:'deny',reason:text,systemMessage:text}:{systemMessage:text},code:0};
    if(event==='BeforeAgent'||event==='AfterTool')return {json:{systemMessage:text,hookSpecificOutput:{additionalContext:text}},code:0};
    return {json:{systemMessage:text},code:0};
  }
  if(event==='PreToolUse')return {json:{hookSpecificOutput:{hookEventName:event,...(level>=2?{permissionDecision:'deny',permissionDecisionReason:text}:{additionalContext:text})},systemMessage:text,...(host==='claude'&&level===3?{continue:false,stopReason:text}:{})},code:0};
  if(event==='UserPromptSubmit'&&level===3)return {json:{decision:'block',reason:text,systemMessage:text},code:0};
  if(host==='claude'&&level===3)return {json:{continue:false,stopReason:text,systemMessage:text},code:0};
  return {json:{systemMessage:text,...(['UserPromptSubmit','SessionStart','PostToolUse'].includes(event)?{hookSpecificOutput:{hookEventName:event,additionalContext:text}}:{})},code:0};
}
export function errorResponse(host,event){
  const message='ActTap unavailable; action denied until auditing recovers.';
  if(host==='antigravity'&&['PreToolUse','PreInvocation','PostInvocation'].includes(event))return response(host,event,{level:2,message});
  if(['PreToolUse','BeforeTool','UserPromptSubmit','BeforeAgent'].includes(event))return {json:null,code:2,message};
  return {json:{systemMessage:message},code:0};
}
