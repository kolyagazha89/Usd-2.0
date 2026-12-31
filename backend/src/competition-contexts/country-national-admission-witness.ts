import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
type Tx=Prisma.TransactionClient;
export type NationalAdmissionWitness={
 registrationId:string;stageId:string;seasonId:string;countryCode:string;seriesCode:string;cycleId:string;assessmentId:string;quoteDigest:string;
 receiptDigest:string;requestDigest:string;source:'PRE_REGISTRATION'|'ON_SITE';safe:boolean;
};
export async function readCountryNationalAdmissionWitness(tx:Tx,registrationId:string){
 const rows=await tx.$queryRaw<NationalAdmissionWitness[]>`SELECT w."registrationId",w."stageId",w."seasonId",w."countryCode",w."seriesCode",w."cycleId",w."assessmentId",w."quoteDigest",w."receiptDigest",w."requestDigest",w.source::text AS source,usd_country_national_admission_safe(w) AS safe FROM "CountryNationalAdmissionWitness" w WHERE w."registrationId"=${registrationId}`;
 return rows.length===1?rows[0]:null;
}
type Create={registrationId:string;stageId:string;seasonId:string;countryCode:string;seriesCode:string;quoteDigest:string;source:'PRE_REGISTRATION'|'ON_SITE';grantOperationId:string|null;grantReceiptDigest:string|null;requestDigest:string;releaseSha:string};
export async function createCountryNationalAdmissionWitness(tx:Tx,input:Create){
 const inserted=await tx.$executeRaw`INSERT INTO "CountryNationalAdmissionWitness" ("registrationId","stageId","seasonId","countryCode","seriesCode","openOperationId","openRequestDigest","cycleId","assessmentId","quoteDigest",source,"grantOperationId","grantReceiptDigest","requestDigest","registrationDigest","receiptDigest","releaseSha")
 SELECT ${input.registrationId},${input.stageId},${input.seasonId},${input.countryCode},${input.seriesCode},o."operationId",o."requestDigest",cy.id,a.id,${input.quoteDigest},${input.source}::"RegistrationSource",${input.grantOperationId}::uuid,${input.grantReceiptDigest},${input.requestDigest},repeat('0',64),repeat('0',64),${input.releaseSha}
 FROM "CountryPartnerStageRegistrationOperation" o JOIN "EntryFeeParticipationCycle" cy ON cy."stageId"=o."stageId" AND cy."registrationId"=${input.registrationId}
 JOIN "EntryFeeCycleState" s ON s."cycleId"=cy.id AND s.status='ACTIVE' JOIN "EntryFeeAssessment" a ON a.id=s."currentAssessmentId" WHERE o."stageId"=${input.stageId} AND o.action='OPEN'`;
 const saved=await readCountryNationalAdmissionWitness(tx,input.registrationId);
 if(inserted!==1||!saved?.safe||saved.requestDigest!==input.requestDigest||saved.quoteDigest!==input.quoteDigest)throw new ConflictException('Не удалось подтвердить национальную регистрацию');
 return saved;
}
