import {readFile,statfs} from 'node:fs/promises';
import {availableParallelism,loadavg,uptime} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
const count=(value:string)=>/^\d+$/.test(value.trim())&&Number.isSafeInteger(Number(value))?Number(value):null;
export function parseHostMemory(text:string){
 const field=(key:string)=>{const m=new RegExp('^'+key+':\\s+(\\d+)\\s+kB\\s*$','m').exec(text);return m?Number(m[1])*1024:null};
 const total=field('MemTotal'),available=field('MemAvailable');
 if(total===null||available===null||total<=0||available>total)return null;
 return {total,available,used:total-available};
}
export function cpuBusyPercent(first:string,second:string){
 const values=(text:string)=>{const row=text.split('\n').find(l=>/^cpu\s/.test(l));const n=row?.trim().split(/\s+/).slice(1,9).map(Number);if(!n||n.length<4||n.some(v=>!Number.isFinite(v)||v<0))return null;return {total:n.reduce((a,b)=>a+b,0),idle:n[3]+(n[4]??0)}};
 const a=values(first),b=values(second);if(!a||!b)return null;const total=b.total-a.total,idle=b.idle-a.idle;
 return total>0&&idle>=0&&idle<=total?Math.round((total-idle)*1000/total)/10:null;
}
export function perCoreCpu(first:string,second:string){
 const rows=(s:string)=>new Map(s.split('\n').flatMap(line=>{const m=/^cpu(\d+)\s+(.*)$/.exec(line);return m?[[Number(m[1]),'cpu '+m[2]] as const]:[]}));
 const a=rows(first),b=rows(second);return [...b].sort(([x],[y])=>x-y).map(([id,line])=>({id,percent:a.has(id)?cpuBusyPercent(a.get(id)!,line):null}));
}
export function parseMemoryStat(text:string){
 const fields=new Map(text.split('\n').map(l=>l.trim().split(/\s+/)).filter(x=>x.length===2).map(([k,v])=>[k,count(v)]));
 const anon=fields.get('anon'),file=fields.get('file'),kernel=fields.get('kernel'),inactiveFile=fields.get('inactive_file');
 return anon==null||file==null?null:{anon,file,kernel:kernel??null,inactiveFile:inactiveFile??null};
}
async function filesystem(){try{const s=await statfs('/');const total=s.blocks*s.bsize,available=s.bavail*s.bsize;return total>0?{total,available,used:total-available}:null}catch{return null}}
export function containerMemory(usage:string,maximum:string){
 const used=count(usage),limit=count(maximum);
 if(used===null||(limit===null&&maximum.trim()!=='max')||limit===0)return null;
 return {used,limit,remaining:limit===null?null:Math.max(0,limit-used)};
}
export function containerCpuPercent(first:number,second:number,elapsedMs:number,cores:number){
 if(![first,second,elapsedMs,cores].every(Number.isFinite)||second<first||elapsedMs<=0||cores<=0)return null;
 return Math.round((second-first)/1000/elapsedMs/cores*1000)/10;
}
const read=async(path:string)=>{try{return await readFile(path,'utf8')}catch{return ''}};
const usage=(s:string)=>count(/^usage_usec\s+(\d+)$/m.exec(s)?.[1]??'');
const cpuQuota=(s:string)=>{const [q,p]=s.trim().split(/\s+/).map(Number);return Number.isFinite(q)&&q>0&&p>0?q/p:null};
export async function collectResourceMetrics(){
 const root='/sys/fs/cgroup/';
 const [stat1,cpu1,mem,used,max,quota,memoryStat,rootFilesystem]=await Promise.all([read('/proc/stat'),read(root+'cpu.stat'),read('/proc/meminfo'),read(root+'memory.current'),read(root+'memory.max'),read(root+'cpu.max'),read(root+'memory.stat'),filesystem()]);
 const started=performance.now();
 await delay(250);
 const [stat2,cpu2]=await Promise.all([read('/proc/stat'),read(root+'cpu.stat')]);
 const a=usage(cpu1),b=usage(cpu2),cores=Math.min(availableParallelism(),cpuQuota(quota)??Infinity);
 return {sampledAt:new Date().toISOString(),host:{scope:'linux-kernel-view',memory:parseHostMemory(mem),cpuPercent:cpuBusyPercent(stat1,stat2),cores:perCoreCpu(stat1,stat2),loadAverage:process.platform==='linux'?loadavg():null,uptimeSeconds:process.platform==='linux'?uptime():null},container:{scope:'cgroup-v2',memory:containerMemory(used,max),breakdown:parseMemoryStat(memoryStat),cpuPercent:a===null||b===null?null:containerCpuPercent(a,b,performance.now()-started,cores),cpuCapacity:cpu1?cores:null},rootFilesystem,api:{rss:process.memoryUsage().rss,heapUsed:process.memoryUsage().heapUsed,uptimeSeconds:process.uptime()}};
}
