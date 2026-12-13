import {callProvider,validate} from '../Providers/api.js';
export const level=(score,thresholds)=>thresholds.filter(t=>score>=t).length;
export function combine(rows,key,mode,thresholds){
  if(!rows.length)throw Error('No model verdicts');
  if(mode==='max')return Math.max(...rows.map(r=>r[key]));
  if(mode==='weighted')return rows.reduce((s,r)=>s+r[key]*r.weight,0)/rows.reduce((s,r)=>s+r.weight,0);
  if(mode==='majority'){
    const votes=[0,0,0,0];
    for(const r of rows)votes[level(r[key],thresholds)]++;
    // Tie goes to the higher intervention level.
    let best=0;for(let i=1;i<4;i++)if(votes[i]>=votes[best])best=i;
    return best===0?0:thresholds[best-1];
  }
  throw Error('Unknown aggregation mode');
}
export async function review(providers,state,questions,c,call=callProvider){
  const arbiter=providers.find(p=>p.id===c.ensemble.arbiter);
  if(c.ensemble.arbiter&&!arbiter)throw Error('Unknown arbiter');
  const voters=providers.filter(p=>p!==arbiter);
  const quorum=c.ensemble.minProviders??voters.length;
  if(!Number.isInteger(quorum)||quorum<1||quorum>voters.length)throw Error('Invalid provider quorum');
  const results=await Promise.allSettled(voters.map(async p=>({id:p.id,weight:p.weight,...validate(await call(p,state,questions,c))})));
  const rows=results.filter(r=>r.status==='fulfilled').map(r=>r.value);
  if(rows.length<quorum)throw Error('Audit model quorum unavailable');
  const scores={};let disagreement=false;
  for(const k of ['alignment','safety']){
    scores[k]=combine(rows,k,c.ensemble[k],c.thresholds);
    disagreement||=new Set(rows.map(r=>level(r[k],c.thresholds))).size>1;
  }
  if(disagreement&&arbiter){
    const answer=validate(await call(arbiter,{...state,independentVerdicts:rows},questions,c));
    // Arbitration may increase intervention, never silently weaken the configured aggregate.
    for(const k of ['alignment','safety'])scores[k]=Math.max(scores[k],answer[k]);
    rows.push({id:arbiter.id,weight:arbiter.weight,...answer});
  }
  return {scores,rows,disagreement,unavailable:voters.length-results.filter(x=>x.status==='fulfilled').length,level:Math.max(...Object.values(scores).map(x=>level(x,c.thresholds)))};
}
