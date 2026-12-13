import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import readline from 'node:readline';
import {root,localPath,readJSON} from '../Core/config.js';
import {detect} from './install.js';

const hosts=['claude','codex','gemini','antigravity','opencode'];
export function suggestedProject(dir=root){
  const parent=path.dirname(dir);
  return /^tools$/i.test(path.basename(parent))?path.dirname(parent):parent;
}
export function parseHosts(input,detected){
  const selected=input.trim()?input.trim().toLowerCase().split(/[\s,]+/):detected;
  if(!selected.length||selected.some(h=>!hosts.includes(h)))return null;
  return [...new Set(selected)];
}
function existingProject(){
  return fs.existsSync(localPath)?readJSON(localPath).project:null;
}
function setup(project,selected){
  return new Promise((resolve,reject)=>{
    const p=spawn(process.execPath,[path.join(root,'cli.js'),'setup',project,...selected],{cwd:project,stdio:'inherit',shell:false});
    p.once('error',reject);p.once('close',(code,signal)=>resolve(code??(signal?1:0)));
  });
}
function editSecrets(file){
  if(process.platform!=='win32')return Promise.resolve(false);
  return new Promise(resolve=>{
    const p=spawn('notepad.exe',[file],{stdio:'ignore',detached:true,shell:false});
    p.once('error',()=>resolve(false));
    p.once('spawn',()=>{p.unref();resolve(true)});
  });
}
export async function runWizard({
  ask,write=console.log,dir=root,boundProject=existingProject(),
  detectHosts=detect,runSetup=setup,openSecrets=editSecrets,
  resolveProject=p=>{const r=fs.realpathSync(p);if(!fs.statSync(r).isDirectory())throw Error('Not a directory');return r}
}){
  write('ActTap setup');
  write('This installs project-level monitoring hooks and starts ActTap.');
  const suggested=boundProject??suggestedProject(dir);
  let project;
  for(;;){
    const input=await ask('Target workspace ['+suggested+'] (q to quit): ');
    if(input===null||input.trim().toLowerCase()==='q')return 0;
    const candidate=input.trim().replace(/^"([^"]*)"$/,'$1')||suggested;
    try{
      project=resolveProject(candidate);
      if(boundProject&&project!==resolveProject(boundProject)){write('This ActTap copy is already bound to '+boundProject+'.');continue}
      if(project===resolveProject(dir)){write('Select the workspace containing ActTap, not ActTap itself.');continue}
      break;
    }catch{write('Invalid workspace directory. Please enter an existing directory.')}
  }
  const detected=detectHosts(project);
  write('Supported hosts: '+hosts.join(', '));
  let selected;
  for(;;){
    const input=await ask('Hosts'+(detected.length?' ['+detected.join(', ')+']':'')+' (comma separated; q to quit): ');
    if(input===null||input.trim().toLowerCase()==='q')return 0;
    selected=parseHosts(input,detected);
    if(selected)break;
    write('Select at least one supported host.');
  }
  write('Workspace: '+project);
  write('Hosts: '+selected.join(', '));
  const confirm=await ask('Install monitoring hooks in this workspace? [Y/n]: ');
  if(confirm===null||!['','y','yes'].includes(confirm.trim().toLowerCase()))return 0;
  for(;;){
    const code=await runSetup(project,selected);
    if(code===0){
      write('Setup completed. Restart the selected host(s), approve their hooks if prompted, and verify ActTap status.');
      write('Save the one-time operator release token shown above privately if this was a fresh installation.');
      return 0;
    }
    if(code!==2){write('Setup did not complete. Review the error above and rerun Setup.cmd after correcting it.');return code}
    const file=path.join(dir,'secrets.md');
    write('Paste only the API keys you intend to use into '+file+' and save it.');
    if(!await openSecrets(file))write('Open the file in your text editor manually.');
    const answer=await ask('After saving, press Enter to continue (q to quit): ');
    if(answer===null||answer.trim().toLowerCase()==='q'){write('Setup not completed; hooks were not installed by this attempt.');return 2}
  }
}
async function main(){
  if(Number(process.versions.node.split('.')[0])<22)throw Error('Node.js 22 or newer is required.');
  const rl=readline.createInterface({input:process.stdin,output:process.stdout,terminal:Boolean(process.stdin.isTTY&&process.stdout.isTTY)});
  // Sequential prompts also work with piped input for testing; EOF cancels instead of accepting defaults.
  const lines=rl[Symbol.asyncIterator]();
  try{
    process.exitCode=await runWizard({ask:async prompt=>{
      process.stdout.write(prompt);
      const next=await lines.next();
      return next.done?null:next.value;
    }});
  }finally{rl.close()}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  main().catch(e=>{console.error('ActTap setup: '+e.message);process.exitCode=1});
}
