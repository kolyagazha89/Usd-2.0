import {createHash,randomBytes} from 'node:crypto';
const MINUTE=60000,RETENTION=10080,ACTIVE=300000,LIMIT=10000;
const buckets=[10,25,50,100,250,500,1000,2000,5000,10000,30000,Infinity];
type RequestBucket={requests:number;serverErrors:number;clientErrors:number;rateLimited:number;duration:number;hist:number[]};
export type ResourcePoint={at:number;cpu:number|null;ram:number|null;apiRam:number|null};
export class OperationalMetrics{
 private requests=new Map<number,RequestBucket>();
 private points=new Map<number,ResourcePoint>();
 private accounts=new Map<string,number>();
 private overflowAt=-Infinity;
 private lastPrune=-Infinity;
 private readonly salt=randomBytes(16);
 constructor(readonly startedAt=Date.now()){}
 private prune(now:number){
  if(now-this.lastPrune<MINUTE)return;
  this.lastPrune=now;
  const cutoff=Math.floor(now/MINUTE)-RETENTION+1;
  for(const k of this.requests.keys())if(k<cutoff)this.requests.delete(k);
  for(const k of this.points.keys())if(k<cutoff)this.points.delete(k);
  for(const [k,v] of this.accounts)if(v<=now-ACTIVE)this.accounts.delete(k);
 }
 record(status:number,ms:number,account?:string,now=Date.now()){
  if(!Number.isFinite(ms)||ms<0||!Number.isInteger(status)||status<100||status>599)return;
  this.prune(now);
  const minute=Math.floor(now/MINUTE);
  const row=this.requests.get(minute)??{requests:0,serverErrors:0,clientErrors:0,rateLimited:0,duration:0,hist:buckets.map(()=>0)};
  row.requests++;if(status>=500)row.serverErrors++;else if(status>=400)row.clientErrors++;if(status===429)row.rateLimited++;
  row.duration+=ms;row.hist[buckets.findIndex(b=>ms<=b)]++;this.requests.set(minute,row);
  if(account&&status<400){const key=createHash('sha256').update(this.salt).update(account).digest('hex');
   if(this.accounts.has(key)||this.accounts.size<LIMIT)this.accounts.set(key,now);else this.overflowAt=now;
  }
 }
 sample(point:ResourcePoint){if(!Number.isFinite(point.at))return;this.prune(point.at);const key=Math.floor(point.at/MINUTE);this.points.set(key,point);while(this.points.size>RETENTION)this.points.delete(this.points.keys().next().value!)}
 summary(now=Date.now()){
  this.prune(now);const since=Math.floor((now-ACTIVE)/MINUTE);
  const rows=[...this.requests].filter(([key])=>key>=since&&key<=Math.floor(now/MINUTE)).map(([,row])=>row);
  const requests=rows.reduce((n,r)=>n+r.requests,0),hist=buckets.map((_,i)=>rows.reduce((n,r)=>n+r.hist[i],0));
  let p95Ms:number|null=null;if(requests){let sum=0;for(let i=0;i<hist.length;i++){sum+=hist[i];if(sum>=Math.ceil(requests*.95)){p95Ms=Number.isFinite(buckets[i])?buckets[i]:null;break}}}
  return {windowMinutes:5,approximateWindow:true,requests,serverErrors:rows.reduce((n,r)=>n+r.serverErrors,0),clientErrors:rows.reduce((n,r)=>n+r.clientErrors,0),rateLimited:rows.reduce((n,r)=>n+r.rateLimited,0),averageMs:requests?Math.round(rows.reduce((n,r)=>n+r.duration,0)/requests):null,p95Ms,activeAccounts:[...this.accounts.values()].filter(at=>at>now-ACTIVE&&at<=now).length,activeAccountsCapped:this.overflowAt>now-ACTIVE,startedAt:new Date(this.startedAt).toISOString()};
 }
 history(now=Date.now(),minutes=60){
  this.prune(now);
  return [...this.points.values()].filter(p=>p.at>=now-minutes*MINUTE&&p.at<=now).sort((a,b)=>a.at-b.at);
 }
 chart(minutes:number,now=Date.now()){
  const step=Math.max(1,Math.ceil(minutes/168)),from=Math.floor(now/MINUTE)-minutes+1;
  const groups=new Map<number,{at:number;cpu:number[];ram:number[];apiRam:number[];requests:number;errors:number;httpSamples:number}>();
  for(let offset=0;offset<minutes;offset+=step){const key=from+offset;groups.set(key,{at:key*MINUTE,cpu:[],ram:[],apiRam:[],requests:0,errors:0,httpSamples:0})}
  const group=(key:number)=>groups.get(from+Math.floor((key-from)/step)*step);
  for(const p of this.history(now,minutes)){const g=group(Math.floor(p.at/MINUTE));if(!g)continue;g.httpSamples++;for(const key of ['cpu','ram','apiRam'] as const)if(p[key]!==null)g[key].push(p[key]!)}
  for(const [key,r] of this.requests){const g=group(key);if(g){g.requests+=r.requests;g.errors+=r.serverErrors;g.httpSamples++}}
  const mean=(v:number[])=>v.length?Math.round(v.reduce((a,b)=>a+b,0)/v.length*10)/10:null;
  return {minutes,stepMinutes:step,startedAt:new Date(this.startedAt).toISOString(),points:[...groups.values()].map(g=>({at:g.at,cpu:mean(g.cpu),cpuPeak:g.cpu.length?Math.max(...g.cpu):null,ram:mean(g.ram),apiRam:mean(g.apiRam),requests:g.httpSamples?g.requests:null,errors:g.httpSamples?g.errors:null}))};
 }
}
export const operationalMetrics=new OperationalMetrics();
