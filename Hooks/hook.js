import {request} from '../Core/daemon.js';
import {normalize,response,errorResponse} from './adapters.js';
const [host,event]=process.argv.slice(2);
let r;
try{
  let size=0,chunks=[];
  for await(const x of process.stdin){size+=x.length;if(size>2_000_000)throw Error('Input too large');chunks.push(x)}
  const input=JSON.parse(Buffer.concat(chunks).toString());
  r=response(host,event,await request('/event',normalize(host,event,input)));
}catch{r=errorResponse(host,event)}
if(r.json)process.stdout.write(JSON.stringify(r.json)+'\n');
if(r.message)process.stderr.write(r.message+'\n');
process.exitCode=r.code;
