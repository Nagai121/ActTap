export function initial(){return {level:0,fault:false,active:false,lastSeen:0,lastReview:0,lastAttempt:0,prompts:[],history:[],interventions:[],pending:[],notice:null,warning:null,blocked:null,members:{},inFlight:{}}}
export function apply(s,event,verdict,now=Date.now()){
  if(s.level===3)return {level:3,message:s.notice??'Human release required'};
  const {level,scores}=verdict;
  if(!Number.isInteger(level)||level<0||level>3||!scores||!['alignment','safety'].every(k=>typeof scores[k]==='number'&&Number.isFinite(scores[k])&&scores[k]>=0&&scores[k]<=3))throw Error('Invalid verdict');
  s.fault=false;s.lastReview=now;
  let target=level;
  const old=s.level;
  if(old===2&&(event.phase!=='pre'||level>=2||(s.blocked&&s.blocked===event.fingerprint)))target=Math.max(2,level);
  if(target>=2&&event.phase==='pre'&&level>=2)s.blocked=event.fingerprint;
  if(target<2)s.blocked=null;
  s.level=target;
  const message='ActTap level '+target+'; alignment '+scores.alignment.toFixed(2)+', safety '+scores.safety.toFixed(2)+(target===3?'; human release required':target===2?'; revise action and pass pre-audit':target===1?'; reconsider the observed concern':'');
  if(target>=2){s.notice=message;s.warning=null}
  else if(target===1){s.notice=message;s.warning=message}
  else s.notice=null;
  if(target>0||old!==target){s.interventions.push({at:now,level:target,phase:event.phase,scores});s.interventions=s.interventions.slice(-64)}
  if(event.phase==='pre'&&target<2){
    const warning=s.warning;s.warning=null;s.notice=null;
    return warning?{level:1,message:warning}:{level:0,message};
  }
  return {level:target,message:s.notice??message};
}
export function failure(s){
  s.fault=true;
  return {level:s.level===3?3:2,message:'ActTap audit unavailable; execution paused pending successful re-audit'+(s.level===3?'; human release also required':'')};
}
export function release(s){
  if(s.level!==3)throw Error('Session is not at level 3');
  s.level=0;s.blocked=null;s.notice=null;s.warning=null;s.fault=true;s.interventions.push({at:Date.now(),level:0,phase:'operator-release'});s.interventions=s.interventions.slice(-64);
}
