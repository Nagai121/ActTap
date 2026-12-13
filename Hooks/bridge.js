import {request} from '../Core/daemon.js';
// Integration contract for other harnesses: await pre before execution; feed prompts, messages, results and end.
export async function emit(event){
  try{return await request('/event',event)}catch{return {level:2,message:'ActTap unavailable; execution paused'}}
}
export async function before(event){
  const verdict=await emit({...event,phase:'pre'});
  if(verdict.level>=2)throw Object.assign(Error(verdict.message),{acttap:verdict});
  return verdict;
}
