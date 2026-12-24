import {HttpException,ServiceUnavailableException} from '@nestjs/common';
import type {ChildProcessByStdio} from 'node:child_process';
import type {Readable,Writable} from 'node:stream';
import type {VoiceIntakeMode} from './dto/on-site-voice.dto';

type Child=ChildProcessByStdio<Writable,Readable,null>;
type Options={startupMs:number;requestMs:number;waitMs:number;idleMs:number;lifetimeMs:number;maxRequests:number};
type Answer={text:string};
type Pending={resolve:(value:Answer)=>void;reject:(reason:Error)=>void;timer:NodeJS.Timeout};
type Session={
 child:Child;ready:boolean;readyPromise:Promise<void>;resolveReady:()=>void;rejectReady:(e:Error)=>void;
 output:string;requests:number;pending:Pending|null;startup?:NodeJS.Timeout;idle?:NodeJS.Timeout;lifetime?:NodeJS.Timeout;
};
const unavailable=()=>new ServiceUnavailableException('Голосовой сервис недоступен. Используйте быстрый текстовый ввод.');

/** One bounded model process, no queue, no transcript cache. Fresh recognizer per request. */
export class VoiceWorker{
 private session:Session|null=null;
 private retiring:Promise<void>|null=null;
 private busy=false;
 constructor(private readonly launch:()=>Child,private readonly options:Options){}
 get active(){return this.session!==null||this.retiring!==null}
 prepare():'ready'|'starting'{
  if(this.retiring&&!this.session)return 'starting';
  const s=this.session??this.start();
  if(s.ready)this.armIdle(s);
  return s.ready?'ready':'starting';
 }
 private start():Session{
  const child=this.launch();
  let resolveReady!:()=>void,rejectReady!:(reason:Error)=>void;
  const readyPromise=new Promise<void>((resolve,reject)=>{resolveReady=resolve;rejectReady=reject});
  // A warmup can fail even without a waiting HTTP request.
  void readyPromise.catch(()=>undefined);
  const s:Session={child,ready:false,readyPromise,resolveReady,rejectReady,output:'',requests:0,pending:null};
  this.session=s;
  s.startup=setTimeout(()=>this.retire(s),this.options.startupMs);
  s.lifetime=setTimeout(()=>this.retire(s),this.options.lifetimeMs);
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',(chunk:string)=>this.consume(s,chunk));
  child.stdout.on('error',()=>this.retire(s));
  child.stdin.on('error',()=>this.retire(s));
  child.once('error',()=>this.retire(s));
  child.once('close',()=>{if(this.session===s)this.retire(s,true)});
  return s;
 }
 private clearIdle(s:Session){if(s.idle){clearTimeout(s.idle);s.idle=undefined}}
 private armIdle(s:Session){
  this.clearIdle(s);
  if(this.session===s&&s.ready&&!this.busy&&!s.pending)s.idle=setTimeout(()=>this.retire(s),this.options.idleMs);
 }
 private consume(s:Session,chunk:string){
  if(this.session!==s)return;
  s.output+=chunk;
  if(s.output.length>4096){this.retire(s);return}
  let pos:number;
  while((pos=s.output.indexOf('\n'))>=0){
   const line=s.output.slice(0,pos);s.output=s.output.slice(pos+1);
   try{
    const message=JSON.parse(line);
    if(!s.ready){
     if(message?.ready!==true)throw new Error('invalid readiness');
     s.ready=true;clearTimeout(s.startup);s.resolveReady();this.armIdle(s);continue;
    }
    const p=s.pending;
    if(!p||typeof message?.text!=='string'||message.text.length>500)throw new Error('invalid reply');
    s.pending=null;clearTimeout(p.timer);s.requests++;
    p.resolve({text:message.text.trim()});
    if(s.requests>=this.options.maxRequests){this.retire(s);return}
   }catch{this.retire(s);return}
  }
 }
 private retire(s:Session,alreadyClosed=false){
  if(this.session!==s)return;
  this.session=null;
  clearTimeout(s.startup);clearTimeout(s.lifetime);this.clearIdle(s);s.output='';
  s.rejectReady(unavailable());
  if(s.pending){clearTimeout(s.pending.timer);s.pending.reject(unavailable());s.pending=null}
  // Do not start a second memory-heavy process while the old one is exiting.
  if(!alreadyClosed){
   const done=new Promise<void>(resolve=>s.child.once('close',()=>resolve()));
   this.retiring=done;
   void done.then(()=>{if(this.retiring===done)this.retiring=null});
   s.child.stdin.destroy();
   s.child.kill('SIGKILL');
  }
 }
 close(){if(this.session)this.retire(this.session)}
 async recognize(audio:Buffer,mode:VoiceIntakeMode='full'):Promise<Answer>{
  if(this.busy)throw new HttpException('Голосовой сервис занят. Используйте текст или повторите попытку.',429);
  this.busy=true;
  let waitTimer:NodeJS.Timeout|undefined;
  try{
   if(this.retiring)await this.retiring;
   const s=this.session??this.start();
   this.clearIdle(s);
   if(!s.ready){
    await Promise.race([s.readyPromise,new Promise<never>((_,reject)=>{waitTimer=setTimeout(()=>reject(new ServiceUnavailableException('Распознаватель ещё загружается. Повторите запись или используйте текст.')),this.options.waitMs)})]);
   }
   if(this.session!==s||!s.ready)throw unavailable();
   const header=Buffer.alloc(4);header.writeUInt32LE(audio.length+(mode==='plate'?0x80000000:0));
   return await new Promise<Answer>((resolve,reject)=>{
    const timer=setTimeout(()=>this.retire(s),this.options.requestMs);
    s.pending={resolve,reject,timer};
    // Keep requests separate. No input queue or previous participant data.
    try{s.child.stdin.write(header);s.child.stdin.write(audio)}catch{this.retire(s)}
   });
  }finally{
   clearTimeout(waitTimer);this.busy=false;
   if(this.session)this.armIdle(this.session);
  }
 }
}
