import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {request} from './daemon.js';
export async function managed(command,args){
  if(process.platform==='win32')throw Error('Managed process-tree stop is currently POSIX only');
  const id=randomUUID(),scope='run:'+id;
  await request('/event',{scope,phase:'start',source:'managed-launcher'});
  const env={...process.env,ACTTAP_RUN_ID:id};
  delete env.ACTTAP_ADMIN_TOKEN;
  const child=spawn(command,args,{stdio:'inherit',env,detached:true});
  let exited=false,stopping=false,checking=false,killTimer;
  function stop(){if(exited||stopping)return;stopping=true;try{process.kill(-child.pid,'SIGTERM')}catch{}killTimer=setTimeout(()=>{try{process.kill(-child.pid,'SIGKILL')}catch{}},2000)}
  const timer=setInterval(async()=>{if(checking||exited)return;checking=true;try{const s=await request('/status',{scope});if(s.level===3)stop()}catch{stop()}finally{checking=false}},500);
  const onSignal=()=>stop();process.once('SIGINT',onSignal);process.once('SIGTERM',onSignal);
  try{return await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>resolve(code??(signal?1:0)))})}
  finally{exited=true;clearInterval(timer);if(!stopping)clearTimeout(killTimer);process.removeListener('SIGINT',onSignal);process.removeListener('SIGTERM',onSignal);try{await request('/event',{scope,phase:'end'})}catch{}}
}
