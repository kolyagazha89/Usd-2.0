import {ConflictException} from '@nestjs/common';
import type {PrismaService} from '../prisma/prisma.service';
import type {CountryPartnerAdminCredential} from '../competition-contexts/country-partner-admin-authority';
import {planNationalFeeCorrection,type NationalFeeRequest} from './national-fee-correction-plan';
import {withNationalFeeCorrectionSnapshot} from './national-fee-correction-snapshot';

type Db=Pick<PrismaService,'$transaction'>;
type SportFlags={shared:boolean;sharedFailed:boolean;vehicle:boolean;passed:boolean;failed:boolean;classInspection:boolean;measurement:boolean;result:boolean;malformed:boolean};
const held=(reason:string)=>({status:'HOLD' as const,reason,moneyMovementAuthorized:false as const,mutationAuthorized:false as const,sportMutationAuthorized:false as const});

/** Source-only diagnostic, not legal refund eligibility or a post-inspection
 * writer. The same current country grant, scope, snapshot/release/venue gates
 * as the existing correction preview apply. Published or cancelled states
 * remain rejected by that locked adapter. Do not mount this as approval. */
export function readNationalFeeSportReconciliationHold(db:Db,req:CountryPartnerAdminCredential,q:NationalFeeRequest){
 return withNationalFeeCorrectionSnapshot(db,req,q,async(s,ctx)=>{
  const plan=planNationalFeeCorrection(s,q);
  if(plan.status==='DENIED')return {...plan,sportMutationAuthorized:false as const};
  if(plan.reason!=='VERSIONED_OPERATION_RECEIPT_REQUIRED'&&plan.reason!=='VERSIONED_CANCELLATION_REQUIRED')return held(plan.reason);
  const rows=await ctx.tx.$queryRaw<SportFlags[]>`SELECT
   EXISTS(SELECT 1 FROM "ParticipantStageInspection" i WHERE i."participantId"=r."participantId" AND i."stageId"=r."stageId") OR r."participantStageInspectionId" IS NOT NULL AS shared,
   EXISTS(SELECT 1 FROM "ParticipantStageInspection" i WHERE i."participantId"=r."participantId" AND i."stageId"=r."stageId" AND i.status='FAILED') AS "sharedFailed",
   EXISTS(SELECT 1 FROM "Inspection" WHERE "registrationId"=r.id) AS vehicle,
   EXISTS(SELECT 1 FROM "Inspection" WHERE "registrationId"=r.id AND status='PASSED') AS passed,
   EXISTS(SELECT 1 FROM "Inspection" WHERE "registrationId"=r.id AND status='FAILED') AS failed,
   EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "RegistrationClassInspection" i ON i."registrationClassId"=rc.id WHERE rc."registrationId"=r.id) AS "classInspection",
   (EXISTS(SELECT 1 FROM "CountryJudgeMeasurementCandidateV2" WHERE "registrationId"=r.id) OR EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "CountryJudgeMeasurementCandidateV2" x ON x."registrationClassId"=rc.id WHERE rc."registrationId"=r.id) OR EXISTS(SELECT 1 FROM "RegionalJudgeMeasurementCandidate" WHERE "registrationId"=r.id) OR EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "RegionalJudgeMeasurementCandidate" x ON x."registrationClassId"=rc.id WHERE rc."registrationId"=r.id)) AS measurement,
   (EXISTS(SELECT 1 FROM "Result" WHERE "registrationId"=r.id) OR EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "Result" x ON x."registrationClassId"=rc.id WHERE rc."registrationId"=r.id)) AS result,
   (r."participantStageInspectionId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "ParticipantStageInspection" i WHERE i.id=r."participantStageInspectionId" AND i."participantId"=r."participantId" AND i."stageId"=r."stageId")) OR (r."teamAffiliationCapturedAt" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "Inspection" WHERE "registrationId"=r.id AND status='PASSED')) AS malformed
   FROM "Registration" r WHERE r.id=${s.registration.registrationId} AND r."stageId"=${s.registration.stageId}`;
  if(rows.length!==1||Object.values(rows[0]).some(v=>typeof v!=='boolean'))throw new ConflictException('Требуется полная актуальная спортивная и финансовая сверка');
  const f=rows[0];
  // Even a valid failed inspection is sport history: local refund rules and
  // a new versioned lifecycle approval are needed, not a balance-only write.
  if(f.malformed||f.passed===true&&(f.failed===true||f.sharedFailed===true))return held('INCONSISTENT_SPORT_HISTORY');
  if(f.result||f.measurement)return held('MEASUREMENT_OR_RESULT_RECONCILIATION_REQUIRED');
  if(!f.shared&&!f.vehicle&&!f.classInspection)return held('PRE_SPORT_WRITER_REQUIRED');
  if(q.kind==='CANCEL')return held('SPORT_CANCELLATION_POLICY_REQUIRED');
  if(f.passed&&'balanceIfRecorded' in plan&&plan.balanceIfRecorded&&plan.balanceIfRecorded.dueMinor!=='0')return held('PAID_INSPECTION_INVALIDATION_REQUIRES_VERSIONED_DECISION');
  if(f.failed)return held('FAILED_INSPECTION_REFUND_POLICY_REQUIRED');
  return held('POST_INSPECTION_FINANCIAL_POLICY_REQUIRED');
 });
}
