import {open} from 'node:fs/promises';
import {constants} from 'node:fs';
const diskNames=new Set(['Ubuntu','Docker','RustFS']);
const serviceNames=new Set(['api','db','frontend','rustfs','caddy']);
const integer=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
const percent=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=100000;
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
export function parseHostReport(raw:string,now=Date.now()){
 try{
  if(Buffer.byteLength(raw)>16384)return null;const v:unknown=JSON.parse(raw);
  if(!object(v)||v.version!==1||typeof v.sampledAt!=='string')return null;
  const ts=Date.parse(v.sampledAt);if(!Number.isFinite(ts)||ts<now-180000||ts>now+60000)return null;
  if(!Array.isArray(v.disks)||v.disks.length>3||!Array.isArray(v.services)||v.services.length>5)return null;
  const disks=[];const services=[];const seen=new Set<string>();
  for(const d of v.disks){if(!object(d)||typeof d.name!=='string'||!diskNames.has(d.name)||seen.has(d.name)||!integer(d.total)||d.total<=0||!integer(d.available)||d.available>d.total)return null;seen.add(d.name);disks.push({name:d.name,total:d.total,available:d.available,used:d.total-d.available})}
  for(const s of v.services){if(!object(s)||typeof s.name!=='string'||!serviceNames.has(s.name)||seen.has(s.name)||typeof s.state!=='string'||!['running','exited','restarting','paused','created','dead'].includes(s.state)||!integer(s.restarts)||!(s.cpuPercent===null||percent(s.cpuPercent))||!(s.memoryUsed===null||integer(s.memoryUsed))||!(s.memoryLimit===null||integer(s.memoryLimit)))return null;seen.add(s.name);services.push({name:s.name,state:s.state,restarts:s.restarts,cpuPercent:s.cpuPercent,memoryUsed:s.memoryUsed,memoryLimit:s.memoryLimit})}
  const b=v.backup;let backup:null|{completedAt:string;revision:string}=null;
  if(object(b)&&typeof b.completedAt==='string'&&typeof b.revision==='string'&&/^[a-f0-9]{40}$/.test(b.revision)&&Number.isFinite(Date.parse(b.completedAt))&&Date.parse(b.completedAt)<=ts+60000)backup={completedAt:b.completedAt,revision:b.revision};
  return {sampledAt:new Date(ts).toISOString(),disks,services,backup};
 }catch{return null}
}
export async function readHostReport(){
 let file:Awaited<ReturnType<typeof open>>|undefined;
 try{file=await open('/run/usd-monitoring/status.json',constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);const stat=await file.stat();if(!stat.isFile()||stat.uid!==0||(stat.mode&0o022)!==0||stat.size>16384)return null;const buf=Buffer.alloc(16385);const {bytesRead}=await file.read(buf,0,buf.length,0);if(bytesRead>16384)return null;return parseHostReport(buf.subarray(0,bytesRead).toString('utf8'))}catch{return null}finally{await file?.close().catch(()=>{})}
}
