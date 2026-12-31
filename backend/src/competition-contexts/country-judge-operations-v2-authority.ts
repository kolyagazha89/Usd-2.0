import {createHash} from 'node:crypto';
import {ForbiddenException,ServiceUnavailableException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {RegionalCalendarCredential} from './regional-staff-active-read';
import {readRegionalStaffCredential} from './regional-staff-active-read';
import {assertCountryStageIntakeConfigured} from './country-partner-stage-registration-proof';
import {requireCountryJudgeStageAssignment} from './country-judge-assignment-v2';
import {requireCountryJudgeV2Release} from './country-judge-assignment-v2-gate';
import {requireJudgeInspectionPolicy,judgeInspectionPolicyDigest} from './regional-judge-inspection-policy';
import {requireMeasurementPolicy,measurementPolicyDigest} from './regional-judge-measurement-policy';

export type V2Credential=RegionalCalendarCredential&{assignmentId:string;stageId:string};
export type JudgeScope={countryCode:string;seriesCode:string;stageId:string};
const denied=()=>new ForbiddenException('Операция судьи недоступна');
export function requireCountryJudgeOperationsRelease(){
 const revision=requireCountryJudgeV2Release();
 if(process.env.USD_COUNTRY_JUDGE_OPERATIONS_RELEASE!=='country-judge-operations-v2'||process.env.USD_COUNTRY_JUDGE_OPERATIONS_RELEASE_SHA!==revision)
  throw new ServiceUnavailableException({code:'COUNTRY_JUDGE_OPERATIONS_V2_DISABLED',message:'Операции судей страны отключены'});
 return revision;
}
export async function inspectionStageLockHint(db:Pick<import('../prisma/prisma.service').PrismaService,'$transaction'>,req:V2Credential){
 requireCountryJudgeOperationsRelease();const c=readRegionalStaffCredential(req);
 if(c.user.sportAuthorityMode!=='SCOPED'||c.user.role!=='PARTICIPANT'||c.user.customRoleId||!/^[A-Za-z0-9_-]{1,128}$/.test(req.stageId)||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(req.assignmentId))throw denied();
 return db.$transaction(async tx=>{const a=await requireCountryJudgeStageAssignment(tx,req,req.assignmentId,req.stageId);return {actorId:a.actorId,stageId:a.stageId};},{isolationLevel:'ReadCommitted',maxWait:3000,timeout:5000});
}
export function countryJudgeInspectionPolicyDigest(p:Parameters<typeof judgeInspectionPolicyDigest>[0]){
 return createHash('sha256').update(JSON.stringify(['usd-country-judge-inspection-v2',judgeInspectionPolicyDigest(p),'SETTLED_EXACT_CYCLE_OR_FREE','EXPLICIT_ASSIGNMENT_STAGE'])).digest('hex');
}
export async function requireJudgeInspectionOperationAuthority(tx:Prisma.TransactionClient,req:V2Credential,stageHint:string){
 const revision=requireCountryJudgeOperationsRelease();if(stageHint!==req.stageId)throw denied();
 const row=await requireCountryJudgeStageAssignment(tx,req,req.assignmentId,req.stageId);
 await assertCountryStageIntakeConfigured(tx,row.stageId);
 const policy=requireJudgeInspectionPolicy(row.countryCode,row.seriesCode,revision);
 return {actorId:row.actorId,row:{...row,policyDigest:countryJudgeInspectionPolicyDigest(policy)},policy};
}
export async function requireMeasurementAuthority(_tx:Prisma.TransactionClient,inspection:Awaited<ReturnType<typeof requireJudgeInspectionOperationAuthority>>){
 const revision=requireCountryJudgeOperationsRelease(),row=inspection.row;
 const policy=requireMeasurementPolicy(row.countryCode,row.seriesCode,row.policyDigest,revision);
 return {...row,policyDigest:measurementPolicyDigest(policy)};
}
