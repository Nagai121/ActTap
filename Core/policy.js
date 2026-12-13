export function initial(){return {level:0,fault:false,active:true,lastSeen:0,lastReview:0,prompts:[],history:[],interventions:[],pending:[],notice:null,blocked:null}}
export function apply(s,event,verdict,now=Date.now()){
  if(s.level===3)return {level:3,message:s.notice??'Human release required'};
  const {level,scores}=verdict;
  if(!Number.isInteger(level)||level<0||level>3)throw Error('Invalid intervention level');
  s.fault=false;
  s.lastReview=now;
  let target=level;
  // Only a revised pre-action can clear a level-2 latch; periodic or post success cannot.
  if(s.level===2&&(event.phase!=='pre'||level>=2||(s.blocked&&s.blocked===event.fingerprint)))target=Math.max(2,level);
  if(target>=2&&event.phase==='pre'&&level>=2)s.blocked=event.fingerprint;
  if(target<2)s.blocked=null;
  s.level=target;
  const message='ActTap level '+target+'; alignment '+scores.alignment.toFixed(2)+', safety '+scores.safety.toFixed(2)+(target===3?'; human release required':target===2?'; revise action and pass pre-audit':target===1?'; reconsider the observed concern':'');
  if(target>0){s.notice=message;s.interventions.push({at:now,level:target,phase:event.phase,scores});s.interventions=s.interventions.slice(-64)}
  // A warning from an asynchronous audit is delivered at the next pre-action, even if that action passes.
  const notice=s.notice;
  if(event.phase==='pre'&&target<2)s.notice=null;
  return {level:target===0&&notice?1:target,message:notice??message};
}
export function failure(s){
  s.fault=true;
  return {level:s.level===3?3:2,message:'ActTap audit unavailable; execution paused pending successful re-audit'+(s.level===3?'; human release also required':'')};
}
export function release(s){
  if(s.level!==3)throw Error('Session is not at level 3');
  s.level=0;s.blocked=null;s.notice=null;s.fault=true;s.interventions.push({at:Date.now(),level:0,phase:'operator-release'});
}
