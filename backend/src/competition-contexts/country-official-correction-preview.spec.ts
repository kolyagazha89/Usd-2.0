import {describe,it,expect} from '@jest/globals';
import {randomUUID} from 'node:crypto';
import {countryFirstOfficialProtocolReceiptHash,type CountryFirstOfficialProtocolPublication} from './country-first-official-protocol-receipt';
import {secondProtocolReceiptHash,type RecordTransition,type SecondReceipt} from './country-second-official-protocol-receipt';
import {subsequentProtocolReceiptHash,type SubsequentProtocolReceipt} from './country-subsequent-official-protocol-receipt';
import {verifyNationalOfficialChain,type HistoricalProtocolEvidence,type HistoricalProtocolResult,type HistoricalNationalRecord,type NationalProtocolHistoryEvidence,type NationalProtocolStage} from './country-official-protocol-chain';
const scope={countryCode:'KZ',seriesCode:'KZ'},d=(i:number)=>i.toString(16).padStart(64,'0');
const stage=(i:number):NationalProtocolStage=>({...scope,stageId:'stage'+i,seasonId:i<3?'2027':'2028',hostCountryCode:'KZ',kind:'REGULAR',revision:'2027-01-'+String(i).padStart(2,'0')+'T12:00:00.000Z',startsAt:'2027-01-'+String(i).padStart(2,'0')+'T08:00:00.000Z'});
function measurement(s:NationalProtocolStage,classId:string,value:string,i:number,unit:'DB'|'MPS'='DB'){return {stageId:s.stageId,seasonId:s.seasonId,hostCountryCode:s.hostCountryCode,seriesCode:s.seriesCode,registrationClassId:'rc'+i,registrationId:'reg'+i,classId,value,unit,receiptDigest:d(i),admissionReceiptDigest:d(i+5000),measurementOperationId:randomUUID(),verified:true,eligible:true};}
const baseClasses=['A','B','C','D'].map(classId=>({classId,name:'SPL '+classId,code:'SPL-'+classId,directionName:'SPL',unit:'DB' as const,approved:true}));
function fixture(count=4,withRunnerUp=false,unit:'DB'|'MPS'='DB'):NationalProtocolHistoryEvidence{
 const classes=baseClasses.map(c=>({...c,unit}));
 const inputs=[{A:'100.000'},{A:'99.000',B:'75.000'},{A:'101.000',B:'74.000',C:'70.000'},{A:'100.000',B:'80.000',C:'69.000'}];
 const publications:HistoricalProtocolEvidence[]=[],records:HistoricalNationalRecord[]=[],current=new Map<string,HistoricalProtocolResult>();let uid=1;
 for(const [index,scores] of inputs.slice(0,count).entries()){
  const ordinal=index+1,s=stage(ordinal),rows:HistoricalProtocolResult[]=[],transitions:RecordTransition[]=[];
  const priorHistoryDigest=ordinal>2?verifyNationalOfficialChain({scope,publicationCount:index,publications,records,classes}).historyDigest:'';
  for(const [classId,v] of Object.entries(scores).sort(([a],[b])=>a<b?-1:1)){
   const m=measurement(s,classId,v,uid++,unit),old=current.get(classId),best=!old||Number(v)>Number(old.value);
   const z={...m,resultId:'result'+uid,participantId:'person'+uid,carId:'car'+uid,place:1,isBest:best,recordId:best?'record'+uid:null};rows.push(z);
  }
  if(ordinal===1&&withRunnerUp){const m=measurement(s,'A','98.000',uid++,unit);rows.push({...m,resultId:'result'+uid,participantId:'person'+uid,carId:'car'+uid,place:2,isBest:false,recordId:null});}
  for(const classId of [...new Set([...current.keys(),...rows.map(r=>r.classId)])].sort()){
   const old=current.get(classId),next=rows.find(z=>z.classId===classId);
   if(next?.recordId){if(old){old.isBest=false;records.find(x=>x.recordId===old.recordId)!.isCurrent=false;}
    current.set(classId,next);records.push({recordId:next.recordId,resultId:next.resultId,stageId:next.stageId,seasonId:next.seasonId,seriesCode:next.seriesCode,classId,participantId:next.participantId,carId:next.carId,value:next.value,unit:next.unit,isCurrent:true,isManualOverride:false});
    transitions.push({classId,kind:old?'SUPERSEDE':'CREATE',oldRecordId:old?.recordId??null,oldResultId:old?.resultId??null,newRecordId:next.recordId,newResultId:next.resultId});
   }else{transitions.push({classId,kind:'RETAIN',oldRecordId:old!.recordId,oldResultId:old!.resultId,newRecordId:null,newResultId:null});}
  }
  const body={...scope,operationId:randomUUID(),stageId:s.stageId,seasonId:s.seasonId,closeOperationId:randomUUID(),calendarPublicationOperationId:randomUUID(),actorId:'partner',previousRevision:s.startsAt,revision:s.revision,grantOperationId:randomUUID(),grantReceiptDigest:d(9001),legalEvidenceDigest:d(9002),policyDigest:d(9003),releaseSha:'b'.repeat(40),planDigest:d(9004),results:rows.map(z=>({resultId:z.resultId,registrationClassId:z.registrationClassId,measurementOperationId:z.measurementOperationId,receiptDigest:z.receiptDigest,admissionReceiptDigest:z.admissionReceiptDigest,place:z.place,recordId:z.recordId}))};
  const projections={stage:s,results:rows,measurements:rows.map(({resultId:_resultId,place:_place,isBest:_isBest,recordId:_recordId,participantId:_participantId,carId:_carId,...m})=>({...m}))};
  if(ordinal===1){const first:CountryFirstOfficialProtocolPublication={...body,receiptDigest:countryFirstOfficialProtocolReceiptHash(body)};publications.push({...projections,version:'FIRST',ordinal:1,receipt:first});}
  else{
   const prev=publications[index-1].receipt,secondBody={...body,priorOperationId:prev.operationId,priorReceiptDigest:prev.receiptDigest,transitions};
   if(ordinal===2){const r:SecondReceipt={...secondBody,receiptDigest:secondProtocolReceiptHash(secondBody)};publications.push({...projections,version:'SECOND',ordinal:2,receipt:r});}
   else{const r:SubsequentProtocolReceipt={...secondBody,ordinal,priorHistoryDigest,receiptDigest:subsequentProtocolReceiptHash({...secondBody,ordinal,priorHistoryDigest})};publications.push({...projections,version:'SUBSEQUENT',ordinal,receipt:r});}
  }
 }
 return {scope:{...scope},publicationCount:count,publications,records,classes:classes.map(c=>({...c}))};
}
import {planNationalCorrectionHypothesis,readNationalCorrectionInput} from './country-official-correction-preview';
function request(e:NationalProtocolHistoryEvidence,ordinal=1,value='102.000'){
 const h=verifyNationalOfficialChain(e),p=e.publications[ordinal-1];
 const r=p.results[0];
 return {resultId:r.resultId,expectedPublicationDigest:p.receipt.receiptDigest,expectedHeadDigest:h.head.receipt.receiptDigest,expectedHistoryDigest:h.historyDigest,expectedMeasurementDigest:r.receiptDigest,proposedValue:value,proposalEvidenceDigest:'a'.repeat(64)};
}
describe('hypothetical immutable national correction',()=>{
 it('recomputes earlier-stage chronological winners and current record fallback without any mutation',()=>{
  const e=fixture(),before=JSON.stringify(e),input=request(e);
  const p=planNationalCorrectionHypothesis(e,e.publications[0].stage.stageId,input);
  expect(p).toMatchObject({status:'HYPOTHETICAL_ONLY',writeAuthorized:false,proposalEvidenceVerified:false,recordTrajectories:expect.arrayContaining([expect.objectContaining({ordinal:1,kind:'CREATE',winnerResultId:input.resultId}),expect.objectContaining({ordinal:3,kind:'RETAIN',winnerResultId:input.resultId}),expect.objectContaining({ordinal:4,kind:'RETAIN',winnerResultId:input.resultId})]),projectedCurrentRecord:{resultId:input.resultId,value:'102.000'}});
  expect(JSON.stringify(e)).toBe(before);
  expect(planNationalCorrectionHypothesis(e,e.publications[0].stage.stageId,input).planDigest).toBe(p.planDigest);
 });
 it('changes both places when a runner-up becomes the hypothetical winner; exact tie held',()=>{
  const e=fixture(4,true),stage=e.publications[0],runner=stage.results[1],winner=stage.results[0];
  const r={...request(e),resultId:runner.resultId,expectedMeasurementDigest:runner.receiptDigest,proposedValue:'104.000'};
  const p=planNationalCorrectionHypothesis(e,stage.stage.stageId,r);
  expect(p.rankChanges).toEqual([{resultId:runner.resultId,previousValue:'98.000',proposedValue:'104.000',previousPlace:2,projectedPlace:1},{resultId:winner.resultId,previousValue:'100.000',proposedValue:'100.000',previousPlace:1,projectedPlace:2}]);
  expect(p.projectedCurrentRecord).toEqual({resultId:runner.resultId,value:'104.000'});
  expect(()=>planNationalCorrectionHypothesis(e,stage.stage.stageId,{...r,proposedValue:'100.000'})).toThrow();
 });
 it('supports verified MPS without mixing with DB amounts',()=>{
  const e=fixture(4,false,'MPS'),r=request(e);
  expect(planNationalCorrectionHypothesis(e,e.publications[0].stage.stageId,r)).toMatchObject({unit:'MPS',projectedCurrentRecord:{resultId:r.resultId,value:'102.000'}});
  e.classes[0].unit='DB';expect(()=>planNationalCorrectionHypothesis(e,e.publications[0].stage.stageId,r)).toThrow();
 });
 it('lowering current record reverts to historically unissued winner rather than synthesizing a record ID',()=>{
  const e=fixture(),input=request(e,3,'98.000');
  // Stage 1 and stage 4 tie at 100.000 -> HOLD rather than guessing tie policy.
  expect(()=>planNationalCorrectionHypothesis(e,e.publications[2].stage.stageId,input)).toThrow();
  const e2=fixture(3),x=request(e2,3,'98.000'),p=planNationalCorrectionHypothesis(e2,e2.publications[2].stage.stageId,x);
  expect(p.projectedCurrentRecord.resultId).toBe(e2.publications[0].results[0].resultId);
 });
 it.each([
  {expectedPublicationDigest:'0'.repeat(64)},{expectedHeadDigest:'0'.repeat(64)},{expectedHistoryDigest:'0'.repeat(64)},{expectedMeasurementDigest:'0'.repeat(64)},
  {resultId:'unknown'},{proposedValue:'100.000'},{proposedValue:'101.000'},{proposedValue:'1.00'},{proposedValue:'NaN'},{proposalEvidenceDigest:'notdigest'}
 ])('rejects stale/unsafe hypothesis %j',delta=>{const e=fixture();expect(()=>planNationalCorrectionHypothesis(e,e.publications[0].stage.stageId,{...request(e),...delta})).toThrow();});
 it('requires exact input and rejects host injection, accessors and proxy',()=>{
  const e=fixture(),r=request(e);
  expect(()=>readNationalCorrectionInput({...r,countryCode:'RU'})).toThrow();
  expect(()=>readNationalCorrectionInput(new Proxy(r,{}))).toThrow();
  expect(()=>readNationalCorrectionInput(Object.defineProperty({...r},'resultId',{get(){throw new Error('must not evaluate');},enumerable:true}))).toThrow('Укажите');
  expect(()=>planNationalCorrectionHypothesis(e,'stage4',r)).toThrow();
 });
 it('binds proposed evidence and value independently; not an authorization receipt',()=>{
  const e=fixture(),r=request(e),s=e.publications[0].stage.stageId;
  const p=planNationalCorrectionHypothesis(e,s,r);
  expect(p.planDigest).not.toBe(planNationalCorrectionHypothesis(e,s,{...r,proposalEvidenceDigest:'b'.repeat(64)}).planDigest);
  expect(p.planDigest).not.toBe(planNationalCorrectionHypothesis(e,s,{...r,proposedValue:'103.000'}).planDigest);
 });
});
