import {spawn,execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {request} from './daemon.js';
export async function managed(command,args){
  const windows=process.platform==='win32';
  const id=randomUUID(),scope='run:'+id;
  await request('/event',{scope,phase:'start',source:'managed-launcher'});
  const env={...process.env,ACTTAP_RUN_ID:id};delete env.ACTTAP_ADMIN_TOKEN;
  const child=spawn(command,args,{stdio:'inherit',env,detached:!windows,windowsHide:false});
  let exited=false,stopping=false,checking=false,killTimer;
  function stop(){
    if(exited||stopping||!child.pid)return;stopping=true;
    if(windows){
      execFile('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true},err=>{if(err&&!exited)try{child.kill()}catch{}});
    }else{
      try{process.kill(-child.pid,'SIGTERM')}catch{}
      killTimer=setTimeout(()=>{if(!exited)try{process.kill(-child.pid,'SIGKILL')}catch{}},2000);
    }
  }
  const timer=setInterval(async()=>{if(checking||exited)return;checking=true;try{const s=await request('/status',{scope},undefined,1500);if(s.level===3)stop()}catch{stop()}finally{checking=false}},500);
  const onSignal=()=>stop();process.once('SIGINT',onSignal);process.once('SIGTERM',onSignal);
  try{return await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>resolve(stopping?1:code??(signal?1:0)))})}
  finally{exited=true;clearInterval(timer);clearTimeout(killTimer);process.removeListener('SIGINT',onSignal);process.removeListener('SIGTERM',onSignal);try{await request('/event',{scope,phase:'end',source:'managed-launcher'},undefined,2000)}catch{}}
}
