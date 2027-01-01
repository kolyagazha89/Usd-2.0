import {describe,it,expect} from '@jest/globals';
import {randomUUID} from 'node:crypto';
import {countryFirstOfficialProtocolReceiptHash,type CountryFirstOfficialProtocolPublication} from './country-first-official-protocol-receipt';
import {secondProtocolReceiptHash,type RecordTransition,type SecondReceipt} from './country-second-official-protocol-receipt';
import {subsequentProtocolReceiptHash,type SubsequentProtocolReceipt} from './country-subsequent-official-protocol-receipt';
import {verifyNationalOfficialChain,reviewHistoricalProtocol,planNextNationalProtocol,type HistoricalProtocolEvidence,type HistoricalProtocolResult,type HistoricalNationalRecord,type NationalProtocolHistoryEvidence,type NationalProtocolStage,type NextProtocolEvidence} from './country-official-protocol-chain';
const scope={countryCode:'KZ',seriesCode:'KZ'},d=(i:number)=>i.toString(16).padStart(64,'0');
const stage=(i:number):NationalProtocolStage=>({...scope,stageId:'stage'+i,seasonId:i<3?'2027':'2028',hostCountryCode:'KZ',kind:'REGULAR',revision:'2027-01-'+String(i).padStart(2,'0')+'T12:00:00.000Z',startsAt:'2027-01-'+String(i).padStart(2,'0')+'T08:00:00.000Z'});
function measurement(s:NationalProtocolStage,classId:string,value:string,i:number){return {stageId:s.stageId,seasonId:s.seasonId,hostCountryCode:s.hostCountryCode,seriesCode:s.seriesCode,registrationClassId:'rc'+i,registrationId:'reg'+i,classId,value,unit:'DB' as const,receiptDigest:d(i),admissionReceiptDigest:d(i+5000),measurementOperationId:randomUUID(),verified:true,eligible:true};}
const classes=['A','B','C','D'].map(classId=>({classId,name:'SPL '+classId,code:'SPL-'+classId,directionName:'SPL',unit:'DB' as const,approved:true}));
function fixture(count=4):NationalProtocolHistoryEvidence{
 const inputs=[{A:'100.000'},{A:'99.000',B:'75.000'},{A:'101.000',B:'74.000',C:'70.000'},{A:'100.000',B:'80.000',C:'69.000'}];
 const publications:HistoricalProtocolEvidence[]=[],records:HistoricalNationalRecord[]=[],current=new Map<string,HistoricalProtocolResult>();let uid=1;
 for(const [index,scores] of inputs.slice(0,count).entries()){
  const ordinal=index+1,s=stage(ordinal),rows:HistoricalProtocolResult[]=[],transitions:RecordTransition[]=[];
  const priorHistoryDigest=ordinal>2?verifyNationalOfficialChain({scope,publicationCount:index,publications,records,classes}).historyDigest:'';
  for(const [classId,v] of Object.entries(scores).sort(([a],[b])=>a<b?-1:1)){
   const m=measurement(s,classId,v,uid++),old=current.get(classId),best=!old||Number(v)>Number(old.value);
   const z={...m,resultId:'result'+uid,participantId:'person'+uid,carId:'car'+uid,place:1,isBest:best,recordId:best?'record'+uid:null};rows.push(z);
  }
  for(const classId of [...new Set([...current.keys(),...rows.map(r=>r.classId)])].sort()){
   const old=current.get(classId),next=rows.find(z=>z.classId===classId);
   if(next?.recordId){if(old){old.isBest=false;records.find(x=>x.recordId===old.recordId)!.isCurrent=false;}
    current.set(classId,next);records.push({recordId:next.recordId,resultId:next.resultId,stageId:next.stageId,seasonId:next.seasonId,seriesCode:next.seriesCode,classId,participantId:next.participantId,carId:next.carId,value:next.value,unit:next.unit,isCurrent:true,isManualOverride:false});
    transitions.push({classId,kind:old?'SUPERSEDE':'CREATE',oldRecordId:old?.recordId??null,oldResultId:old?.resultId??null,newRecordId:next.recordId,newResultId:next.resultId});
   }else{transitions.push({classId,kind:'RETAIN',oldRecordId:old!.recordId,oldResultId:old!.resultId,newRecordId:null,newResultId:null});}
  }
  const body={...scope,operationId:randomUUID(),stageId:s.stageId,seasonId:s.seasonId,closeOperationId:randomUUID(),calendarPublicationOperationId:randomUUID(),actorId:'partner',previousRevision:s.startsAt,revision:s.revision,grantOperationId:randomUUID(),grantReceiptDigest:d(9001),legalEvidenceDigest:d(9002),policyDigest:d(9003),releaseSha:'b'.repeat(40),planDigest:d(9004),results:rows.map(z=>({resultId:z.resultId,registrationClassId:z.registrationClassId,measurementOperationId:z.measurementOperationId,receiptDigest:z.receiptDigest,admissionReceiptDigest:z.admissionReceiptDigest,place:z.place,recordId:z.recordId}))};
  const projections={stage:s,results:rows,measurements:rows.map(({resultId,place,isBest,recordId,participantId,carId,...m})=>({...m}))};
  if(ordinal===1){const first:CountryFirstOfficialProtocolPublication={...body,receiptDigest:countryFirstOfficialProtocolReceiptHash(body)};publications.push({...projections,version:'FIRST',ordinal:1,receipt:first});}
  else{
   const prev=publications[index-1].receipt,secondBody={...body,priorOperationId:prev.operationId,priorReceiptDigest:prev.receiptDigest,transitions};
   if(ordinal===2){const r:SecondReceipt={...secondBody,receiptDigest:secondProtocolReceiptHash(secondBody)};publications.push({...projections,version:'SECOND',ordinal:2,receipt:r});}
   else{const r:SubsequentProtocolReceipt={...secondBody,ordinal,priorHistoryDigest,receiptDigest:subsequentProtocolReceiptHash({...secondBody,ordinal,priorHistoryDigest})};publications.push({...projections,version:'SUBSEQUENT',ordinal,receipt:r});}
  }
 }
 return {scope:{...scope},publicationCount:count,publications,records,classes:classes.map(c=>({...c}))};
}
function next(e=fixture()):NextProtocolEvidence{
 const h=verifyNationalOfficialChain(e),s=stage(e.publicationCount+1);
 return {...e,candidateStage:s,candidateMeasurements:[measurement(s,'A','102.000',100),measurement(s,'B','79.000',101),measurement(s,'D','80.000',102)],expectedStageRevision:s.revision,expectedHeadDigest:h.head.receipt.receiptDigest,expectedHistoryDigest:h.historyDigest};
}
describe('bounded N-stage official chain and current records',()=>{
 it('reconstructs current flags through four stages, not newest stage winner',()=>{
  const e=fixture(),before=JSON.stringify(e),h=verifyNationalOfficialChain(e);
  expect(h.head.ordinal).toBe(4);expect(h.current.get('A')).toMatchObject({stageId:'stage3',value:'101.000'});expect(h.current.get('B')).toMatchObject({stageId:'stage4',value:'80.000'});expect(h.current.get('C')).toMatchObject({stageId:'stage3',value:'70.000'});
  const p=planNextNationalProtocol(next(e));
  expect(p).toMatchObject({ordinal:5,publicationAuthorized:false,recordActions:[
   {classId:'A',kind:'SUPERSEDE',demoteRecordId:h.current.get('A')!.recordId},
   {classId:'B',kind:'RETAIN',recordId:h.current.get('B')!.recordId},
   {classId:'C',kind:'RETAIN',recordId:h.current.get('C')!.recordId},
   {classId:'D',kind:'CREATE'},
  ]});expect(JSON.stringify(e)).toBe(before);
 });
 it('reviews unchanged historical first receipt after actual demotion without claiming current bests',()=>{
  const e=fixture(),p=e.publications[0],projection=reviewHistoricalProtocol(e,p.stage.stageId,p.receipt.operationId);
  expect(p.results[0].isBest).toBe(false);expect(projection).toMatchObject({ordinal:1,receiptDigest:p.receipt.receiptDigest,recordCount:1,historicalOnly:true,publicationAuthorized:false});expect(projection.headReceiptDigest).toBe(e.publications[3].receipt.receiptDigest);
 });
 it.each([
  (e:NationalProtocolHistoryEvidence)=>{e.publications[2].ordinal=4},
  (e:NationalProtocolHistoryEvidence)=>{e.publications[1].stage.startsAt=e.publications[0].stage.startsAt},
  (e:NationalProtocolHistoryEvidence)=>{e.publications[0].results[0].isBest=true},
  (e:NationalProtocolHistoryEvidence)=>{e.publications[2].results[0].participantId='wrong-person'},
  (e:NationalProtocolHistoryEvidence)=>{e.records[0].isCurrent=true},
  (e:NationalProtocolHistoryEvidence)=>{e.records.push({...e.records[0],recordId:'manual',isManualOverride:true})},
  (e:NationalProtocolHistoryEvidence)=>{e.records.pop()},
  (e:NationalProtocolHistoryEvidence)=>{e.publications[1].measurements[0].value='100.000'},
  (e:NationalProtocolHistoryEvidence)=>{e.publications[2].measurements[0].verified=false},
  (e:NationalProtocolHistoryEvidence)=>{e.publicationCount++},
  (e:NationalProtocolHistoryEvidence)=>{e.classes[0].directionName='BassRace'},
  (e:NationalProtocolHistoryEvidence)=>{e.publications[1].stage.hostCountryCode='RU'},
  (e:NationalProtocolHistoryEvidence)=>{e.publications[2].results[0].measurementOperationId=e.publications[0].results[0].measurementOperationId},
  (e:NationalProtocolHistoryEvidence)=>{e.publications[1].results[0].registrationId=e.publications[0].results[0].registrationId},
  (e:NationalProtocolHistoryEvidence)=>{const p=e.publications[2];if(p.version==='SUBSEQUENT'){p.receipt.priorReceiptDigest=d(88);p.receipt.receiptDigest=subsequentProtocolReceiptHash(p.receipt);}},
  (e:NationalProtocolHistoryEvidence)=>{const p=e.publications[2];if(p.version==='SUBSEQUENT'){p.receipt.transitions[0].oldResultId='forged';p.receipt.receiptDigest=subsequentProtocolReceiptHash(p.receipt);}},
 ])('rejects inconsistent historical evidence %#',mutate=>{const e=fixture();mutate(e);expect(()=>verifyNationalOfficialChain(e)).toThrow();});
 it.each([
  (e:NextProtocolEvidence)=>{e.expectedHeadDigest=d(999)},
  (e:NextProtocolEvidence)=>{e.expectedHistoryDigest=d(998)},
  (e:NextProtocolEvidence)=>{e.candidateMeasurements[0].value='101.000'},
  (e:NextProtocolEvidence)=>{e.candidateMeasurements[0].value='NaN'},
  (e:NextProtocolEvidence)=>{e.candidateMeasurements[0].measurementOperationId=e.publications[2].results[0].measurementOperationId},
  (e:NextProtocolEvidence)=>{e.candidateMeasurements[0].admissionReceiptDigest=e.publications[0].results[0].admissionReceiptDigest},
  (e:NextProtocolEvidence)=>{e.candidateStage.startsAt=e.publications[3].stage.startsAt},
  (e:NextProtocolEvidence)=>{e.candidateMeasurements.push({...e.candidateMeasurements[0],registrationId:'tie-reg',registrationClassId:'tie-rc',receiptDigest:d(888),admissionReceiptDigest:d(887),measurementOperationId:randomUUID()})},
 ])('rejects stale/unsafe next proof %#',mutate=>{const e=next();mutate(e);expect(()=>planNextNationalProtocol(e)).toThrow();});
});
