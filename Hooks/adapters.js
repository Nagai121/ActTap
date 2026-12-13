const phaseMap={SessionStart:'start',UserPromptSubmit:'prompt',PreToolUse:'pre',PostToolUse:'post',PostToolUseFailure:'post',Stop:'stop',SessionEnd:'end',SubagentStart:'message',SubagentStop:'post',BeforeAgent:'prompt',BeforeTool:'pre',AfterTool:'post',AfterAgent:'stop'};
export function normalize(host,event,p,runId=process.env.ACTTAP_RUN_ID){
  const phase=phaseMap[event];if(!phase)throw Error('Unsupported hook event '+event);
  const id=p.session_id??p.sessionID??p.sessionId??p.conversation_id;
  if(!runId&&!id)throw Error('Missing host session identity');
  return {scope:runId?'run:'+runId:host+':'+id,phase,host,agent:p.agent_id??p.agent_type??p.agentId,source:phase==='prompt'?'human-or-host-submitted':phase==='message'?'parent-agent':'host',text:p.prompt??p.prompt_text??p.message??p.task??p.description??'',tool:p.tool_name??p.toolName,input:p.tool_input??p.toolInput,result:p.tool_response??p.tool_output??p.toolResponse??p.last_assistant_message??p.response,cwd:p.cwd,turn:p.turn_id,call:p.tool_use_id??p.call_id,at:Date.now()};
}
export function response(host,event,verdict){
  const {level,message}=verdict;
  if(!Number.isInteger(level)||level<0||level>3)throw Error('Bad daemon response');
  const text=message||'ActTap intervention';
  if(level===0)return {json:{},code:0};
  if(host==='gemini'){
    if(event==='BeforeTool')return {json:level>=2?{decision:'deny',reason:text,systemMessage:text}:{systemMessage:text,hookSpecificOutput:{additionalContext:text}},code:0};
    if(event==='BeforeAgent')return {json:level===3?{decision:'deny',reason:text,systemMessage:text}:{systemMessage:text,hookSpecificOutput:{additionalContext:text}},code:0};
    return {json:{systemMessage:text},code:0};
  }
  if(event==='PreToolUse')return {json:{hookSpecificOutput:{hookEventName:event,...(level>=2?{permissionDecision:'deny',permissionDecisionReason:text}:{additionalContext:text})},systemMessage:text},code:0};
  if(event==='UserPromptSubmit'&&level===3)return {json:{decision:'block',reason:text,systemMessage:text},code:0};
  if(host==='claude'&&level===3)return {json:{continue:false,stopReason:text,systemMessage:text},code:0};
  // Stop hooks must not request infinite continuation on a latched stop.
  return {json:{systemMessage:text,...(['UserPromptSubmit','SessionStart','PostToolUse'].includes(event)?{hookSpecificOutput:{hookEventName:event,additionalContext:text}}:{})},code:0};
}
export function errorResponse(host,event){
  const message='ActTap unavailable; action denied until auditing recovers.';
  if(['PreToolUse','BeforeTool','UserPromptSubmit','BeforeAgent'].includes(event))return {json:null,code:2,message};
  return {json:{systemMessage:message},code:0};
}
