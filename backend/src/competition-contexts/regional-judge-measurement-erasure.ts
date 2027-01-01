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
  if(v2.length){
   const [published]=await tx.$queryRaw<{present?:boolean;secondPresent?:boolean;subsequentPresent?:boolean}[]>`SELECT to_regclass('public."CountryFirstOfficialProtocolPublication"') IS NOT NULL AS present,to_regclass('public."CountrySecondOfficialProtocolPublication"') IS NOT NULL AS "secondPresent",to_regclass('public."CountrySubsequentOfficialProtocolPublication"') IS NOT NULL AS "subsequentPresent"`;
   if(published?.present===true){
    const retained=await tx.$queryRaw<{found:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "CountryFirstOfficialProtocolPublication" p JOIN "CountryJudgeMeasurementCandidateV2" m ON m."stageId"=p."stageId" WHERE m."operationId"::text=ANY(${v2.map(r=>r.operationId)}::text[])) AS found`;
    if(retained.length!==1||retained[0].found!==false)throw new ConflictException({code:'NATIONAL_OFFICIAL_MEASUREMENT_ERASURE_HOLD',message:'Удаление затрагивает замер опубликованного национального протокола. Требуется отдельное решение о хранении или обезличивании; результаты и доказательства должны сохраниться.'});
   }
   if(published?.secondPresent===true){
    const retained=await tx.$queryRaw<{found:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "CountrySecondOfficialProtocolPublication" p JOIN "CountryJudgeMeasurementCandidateV2" m ON m."stageId"=p."stageId" WHERE m."operationId"::text=ANY(${v2.map(r=>r.operationId)}::text[])) AS found`;
    if(retained.length!==1||retained[0].found!==false)throw new ConflictException({code:'NATIONAL_OFFICIAL_MEASUREMENT_ERASURE_HOLD',message:'Удаление затрагивает замер опубликованного повторного национального протокола; требуется отдельное решение по хранению или обезличиванию.'});
   }
   if(published?.subsequentPresent===true){
    const retained=await tx.$queryRaw<{found:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "CountrySubsequentOfficialProtocolPublication" p JOIN "CountryJudgeMeasurementCandidateV2" m ON m."stageId"=p."stageId" WHERE m."operationId"::text=ANY(${v2.map(r=>r.operationId)}::text[])) AS found`;
    if(retained.length!==1||retained[0].found!==false)throw new ConflictException({code:'NATIONAL_OFFICIAL_MEASUREMENT_ERASURE_HOLD',message:'Удаление затрагивает замер опубликованного последующего национального протокола; требуется отдельное решение по хранению или обезличиванию.'});
   }
  }
  candidates.push(...v2);
 }
 if(authorities.length>10000||candidates.length>10000||[...authorities,...candidates].some(r=>!r||typeof r.operationId!=='string'||typeof r.receiptDigest!=='string'||!/^[a-f0-9]{64}$/.test(r.receiptDigest)))throw new ConflictException('Не удалось проверить журнал черновиков замеров');
 return {authorities,candidates};
}
