import {createHash} from 'node:crypto';
import {HttpException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
const limit=()=>new HttpException({code:'REGIONAL_JUDGE_READ_LIMIT',message:'Слишком много запросов. Повторите позже.'},429);
/** Bounded process-local budget for authenticated exact lookup/reconciliation.
 * Current single API deployment; multi-replica activation requires distributed
 * quota review. No raw identities/contact data kept in the cache. */
export class JudgeInspectionReadLimiter{
 private readonly buckets=new Map<string,{count:number;until:number}>();
 private nextCleanup=0;
 constructor(private readonly clock:()=>number=Date.now){}
 consume(actorId:string){
  const now=this.clock();if(now>=this.nextCleanup||this.buckets.size>=4096){for(const [k,v] of this.buckets)if(v.until<=now)this.buckets.delete(k);this.nextCleanup=now+60000;}
  const key=createHash('sha256').update('usd-regional-judge-read-v1:'+actorId).digest('hex');let row=this.buckets.get(key);
  if(!row||row.until<=now){if(!row&&this.buckets.size>=4096)throw limit();row={count:0,until:now+60000};this.buckets.set(key,row);}if(row.count>=40)throw limit();row.count++;
 }
}
export const judgeInspectionReadLimiter=new JudgeInspectionReadLimiter();
/** Cross-process one concurrent preview/reconcile/capability per actor; only
 * GET operations use this independent try-lock. Never grabs a foreign actor. */
export async function tryJudgeReadConcurrency(tx:Prisma.TransactionClient,actorId:string){const rows=await tx.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock(hashtext('usd-regional-judge-read-v1'),hashtext(${actorId})) AS locked`;if(rows.length!==1||rows[0].locked!==true)throw limit();}
