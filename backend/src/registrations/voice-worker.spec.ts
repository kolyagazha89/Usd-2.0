import {spawn} from 'node:child_process';
import {VoiceWorker} from './voice-worker';

const script=String.raw`
let pending=Buffer.alloc(0),count=0;
process.stdout.write(JSON.stringify({ready:true})+'\n');
process.stdin.on('data',data=>{
 pending=Buffer.concat([pending,data]);
 while(pending.length>=4){
  const header=pending.readUInt32LE(0),mode=header>>>31,n=header&0x7fffffff;if(pending.length<4+n)return;
  const audio=pending.subarray(4,4+n);pending=pending.subarray(4+n);
  if(audio[0]===99)continue;
  if(audio[0]===88){process.stdout.write('broken\n');continue;}
  process.stdout.write(JSON.stringify({text:mode?'plate':String(++count)})+'\n');
 }
});
`;
function fixture(){
 let launches=0;
 const worker=new VoiceWorker(()=>{launches++;return spawn(process.execPath,['-e',script],{stdio:['pipe','pipe','ignore']})},{startupMs:2000,requestMs:1000,waitMs:1500,idleMs:3000,lifetimeMs:10000,maxRequests:2});
 return {worker,launches:()=>launches};
}
describe('reusable bounded voice worker',()=>{
 it('starts on prepare, reuses loaded model and recycles after the bounded number of requests',async()=>{
  const {worker,launches}=fixture();
  try{
   expect(worker.prepare()).toBe('starting');
   expect(await worker.recognize(Buffer.alloc(3200))).toEqual({text:'1'});
   expect(worker.prepare()).toBe('ready');
   expect(await worker.recognize(Buffer.alloc(3200))).toEqual({text:'2'});
   expect(launches()).toBe(1);
   expect(await worker.recognize(Buffer.alloc(3200))).toEqual({text:'1'});
   expect(launches()).toBe(2);
  }finally{worker.close()}
 });
 it('rejects concurrent requests instead of queuing participant audio',async()=>{
  const {worker}=fixture();
  try{
   const first=worker.recognize(Buffer.alloc(3200,99));
   await expect(worker.recognize(Buffer.alloc(3200))).rejects.toMatchObject({status:429});
   await expect(first).rejects.toMatchObject({status:503});
   expect(await worker.recognize(Buffer.alloc(3200))).toEqual({text:'1'});
  }finally{worker.close()}
 });
 it('discards a failed or malformed worker, never returns stale text',async()=>{
  const {worker,launches}=fixture();
  try{
   await expect(worker.recognize(Buffer.alloc(3200,88))).rejects.toMatchObject({status:503});
   expect(await worker.recognize(Buffer.alloc(3200))).toEqual({text:'1'});
   expect(launches()).toBe(2);
  }finally{worker.close()}
 });
});

describe('voice readiness lease',()=>{
 it('refreshes idle deadline for a ready model while staff is about to record',async()=>{
  let launches=0;
  const worker=new VoiceWorker(()=>{launches++;return spawn(process.execPath,['-e',script],{stdio:['pipe','pipe','ignore']})},{startupMs:2000,requestMs:1000,waitMs:1500,idleMs:500,lifetimeMs:10000,maxRequests:8});
  const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
  try{
   await worker.recognize(Buffer.alloc(3200));
   await sleep(300);
   expect(worker.prepare()).toBe('ready');
   await sleep(300);
   expect(await worker.recognize(Buffer.alloc(3200))).toEqual({text:'2'});
   expect(launches).toBe(1);
  }finally{worker.close()}
 });
});

describe('plate-only recognition mode',()=>{
 it('passes a bounded mode flag without changing the PCM length or next request',async()=>{
  const {worker}=fixture();
  try{
   expect(await worker.recognize(Buffer.alloc(3200),'plate')).toEqual({text:'plate'});
   expect(await worker.recognize(Buffer.alloc(3200))).toEqual({text:'1'});
  }finally{worker.close()}
 });
});
