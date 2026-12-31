import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
type Tx=Pick<Prisma.TransactionClient,'$queryRaw'>;
export type MeasurementErasure={authorities:{operationId:string;userId:string;actorId:string|null;generation:number;receiptDigest:string}[];candidates:{operationId:string;actorId:string;subjectUserId:string;participantId:string;stageId:string;registrationId:string;receiptDigest:string;v2?:true}[]};
export async function measurementErasureSnapshot(tx:Tx,kind:string,id:string):Promise<MeasurementErasure>{
 const authorities=kind==='user'?await tx.$queryRaw<MeasurementErasure['authorities']>`SELECT "operationId"::text,"userId","actorId",generation,"receiptDigest" FROM "RegionalJudgeMeasurementAuthority" WHERE "userId"=${id} OR "actorId"=${id} ORDER BY "operationId" LIMIT 10001`:[];
 const candidates=await tx.$queryRaw<MeasurementErasure['candidates']>`SELECT "operationId"::text,"actorId","subjectUserId","participantId","stageId","registrationId","receiptDigest" FROM "RegionalJudgeMeasurementCandidate" WHERE (${kind}='user' AND ("actorId"=${id} OR "subjectUserId"=${id})) OR (${kind}='participant' AND "participantId"=${id}) OR (${kind}='stage' AND "stageId"=${id}) ORDER BY "operationId" LIMIT 10001`;
 // V2 table may not exist during a code-before-schema rollout. If the
 // catalog confirms it is present, snapshot its immutable receipts separately.
 const [catalog]=await tx.$queryRaw<{present?:boolean}[]>`SELECT to_regclass('public."CountryJudgeMeasurementCandidateV2"') IS NOT NULL AS present /* RegionalJudgeMeasurementCandidate compatibility */`;
 if(catalog?.present===true){
  const v2=await tx.$queryRaw<MeasurementErasure['candidates']>`SELECT "operationId"::text,"actorId","subjectUserId","participantId","stageId","registrationId","receiptDigest",true AS v2 FROM "CountryJudgeMeasurementCandidateV2" WHERE (${kind}='user' AND ("actorId"=${id} OR "subjectUserId"=${id})) OR (${kind}='participant' AND "participantId"=${id}) OR (${kind}='stage' AND "stageId"=${id}) ORDER BY "operationId" LIMIT 10001`;
  candidates.push(...v2);
 }
 if(authorities.length>10000||candidates.length>10000||[...authorities,...candidates].some(r=>!r||typeof r.operationId!=='string'||typeof r.receiptDigest!=='string'||!/^[a-f0-9]{64}$/.test(r.receiptDigest)))throw new ConflictException('Не удалось проверить журнал черновиков замеров');
 return {authorities,candidates};
}
