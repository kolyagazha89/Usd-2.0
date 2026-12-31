import {describe,it,expect} from '@jest/globals';
import {randomUUID} from 'node:crypto';
import {countryFirstOfficialProtocolReceiptHash} from './country-first-official-protocol-receipt';
import {planSecondNationalProtocol,type SecondNationalProtocolEvidence} from './country-repeat-official-protocol';
const dg=(n:number)=>n.toString(16).padStart(64,'0');
function fixture():SecondNationalProtocolEvidence{
 const oldStage={stageId:'old',seasonId:'old-season',hostCountryCode:'KZ',countryCode:'KZ',seriesCode:'KZ',kind:'REGULAR' as const,revision:'2027-01-01T10:01:00.000Z'};
 const stage={...oldStage,stageId:'new',seasonId:'new-season',revision:'2027-02-01T10:01:00.000Z'};
 const priorResults=['a','b','c'].map((classId,i)=>({stageId:oldStage.stageId,seasonId:oldStage.seasonId,hostCountryCode:'KZ',seriesCode:'KZ',classId,registrationClassId:'old-rc-'+classId,registrationId:'old-r-'+classId,resultId:'old-result-'+classId,receiptDigest:dg(i+1),admissionReceiptDigest:dg(i+11),measurementOperationId:randomUUID(),value:'100.000',unit:'DB' as const,place:1,isBest:true,verified:true,eligible:true,recordId:'old-record-'+classId}));
 const body={operationId:randomUUID(),stageId:oldStage.stageId,seasonId:oldStage.seasonId,countryCode:'KZ',seriesCode:'KZ',closeOperationId:randomUUID(),calendarPublicationOperationId:randomUUID(),actorId:'partner',previousRevision:'2027-01-01T10:00:00.000Z',revision:oldStage.revision,grantOperationId:randomUUID(),grantReceiptDigest:dg(21),legalEvidenceDigest:dg(22),policyDigest:dg(23),releaseSha:'b'.repeat(40),planDigest:dg(24),results:priorResults.map(({resultId,registrationClassId,measurementOperationId,receiptDigest,admissionReceiptDigest,place,recordId})=>({resultId,registrationClassId,measurementOperationId,receiptDigest,admissionReceiptDigest,place,recordId}))};
 const receipt={...body,receiptDigest:countryFirstOfficialProtocolReceiptHash(body)};
 const records=priorResults.map(r=>({recordId:r.recordId,resultId:r.resultId,stageId:r.stageId,seasonId:r.seasonId,seriesCode:r.seriesCode,classId:r.classId,value:r.value,unit:r.unit,isCurrent:true,isManualOverride:false}));
 const candidates=['a','b','d'].map((classId,i)=>({stageId:stage.stageId,seasonId:stage.seasonId,seriesCode:'KZ',hostCountryCode:'KZ',registrationClassId:'new-rc-'+classId,classId,receiptDigest:dg(i+31),value:i===0?'101.000':'99.000',unit:'DB' as const,verified:true,eligible:true}));
 return {scope:{seriesCode:'KZ',countryCode:'KZ'},stage,priorStage:oldStage,priorReceipt:receipt,expectedPriorReceiptDigest:receipt.receiptDigest,expectedStageRevision:stage.revision,priorPublicationCount:1,priorResults,priorMeasurements:priorResults.map(({resultId,place,isBest,recordId,...m})=>({...m})),records,candidates,classes:['a','b','c','d'].map(classId=>({classId,name:'SPL '+classId,code:'SPL-'+classId,directionName:'SPL',unit:'DB' as const,approved:true}))};
}
describe('dormant second-national protocol planner',()=>{
 it('plans exact higher, lower and new class separately, leaves unused record unchanged, without mutation',()=>{
  const e=fixture(),before=JSON.stringify(e);const p=planSecondNationalProtocol(e);
  expect(p).toMatchObject({status:'READY_FOR_REVIEW',readOnly:true,publicationAuthorized:false,recordActions:[
   {classId:'a',kind:'SUPERSEDE',demoteRecordId:'old-record-a',clearBestResultId:'old-result-a',winnerRegistrationClassId:'new-rc-a'},
   {classId:'b',kind:'RETAIN',recordId:'old-record-b'},
   {classId:'c',kind:'RETAIN',recordId:'old-record-c'},
   {classId:'d',kind:'CREATE',winnerRegistrationClassId:'new-rc-d'}
  ]});expect(JSON.stringify(e)).toBe(before);
 });
 it('holds equal current record values',()=>{const e=fixture();e.candidates[0].value='100.000';expect(()=>planSecondNationalProtocol(e)).toThrow();});
 it.each([
  (e:SecondNationalProtocolEvidence)=>{e.priorResults[0].seriesCode='RU'},
  (e:SecondNationalProtocolEvidence)=>{e.records[0].seasonId='wrong'},
  (e:SecondNationalProtocolEvidence)=>{e.expectedStageRevision=e.priorStage.revision},
  (e:SecondNationalProtocolEvidence)=>{e.expectedPriorReceiptDigest=dg(88)},
  (e:SecondNationalProtocolEvidence)=>{e.priorResults[0].verified=false},
  (e:SecondNationalProtocolEvidence)=>{e.priorResults.push(e.priorResults[0])},
  (e:SecondNationalProtocolEvidence)=>{e.records[0].isManualOverride=true},
  (e:SecondNationalProtocolEvidence)=>{e.candidates[0].value='1e2'},
  (e:SecondNationalProtocolEvidence)=>{e.classes[0].directionName='BassRace'},
  (e:SecondNationalProtocolEvidence)=>{e.priorPublicationCount=2},
  (e:SecondNationalProtocolEvidence)=>{e.records.pop()},
  (e:SecondNationalProtocolEvidence)=>{e.candidates[0].hostCountryCode='RU'},
  (e:SecondNationalProtocolEvidence)=>{e.priorResults[0].receiptDigest=dg(99)},
  (e:SecondNationalProtocolEvidence)=>{e.priorResults[0].value='98.000';e.records[0].value='98.000'},
  (e:SecondNationalProtocolEvidence)=>{e.priorMeasurements[0].admissionReceiptDigest=dg(99)},
  (e:SecondNationalProtocolEvidence)=>{e.priorMeasurements[0].verified=false},
 ])('fails closed on inconsistent evidence %#',(mutate)=>{const e=fixture();mutate(e);expect(()=>planSecondNationalProtocol(e)).toThrow();});
});
