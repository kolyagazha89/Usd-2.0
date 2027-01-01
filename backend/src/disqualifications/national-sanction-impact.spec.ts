import {describe,it,expect} from '@jest/globals';
import {countryFirstOfficialProtocolReceiptHash,type CountryFirstOfficialProtocolPublication} from '../competition-contexts/country-first-official-protocol-receipt';
import {secondProtocolReceiptHash,type RecordTransition,type SecondReceipt} from '../competition-contexts/country-second-official-protocol-receipt';
import {subsequentProtocolReceiptHash,type SubsequentProtocolReceipt} from '../competition-contexts/country-subsequent-official-protocol-receipt';
import {verifyNationalOfficialChain,type NationalProtocolHistoryEvidence,type NationalProtocolStage,type HistoricalProtocolEvidence,type HistoricalProtocolResult,type HistoricalNationalRecord} from '../competition-contexts/country-official-protocol-chain';
import {planNationalSanctionImpact,readNationalSanctionTarget} from './national-sanction-impact';
const scope={countryCode:'KZ',seriesCode:'KZ'};
const digest=(i:number)=>i.toString(16).padStart(64,'0');
const stage=(i:number):NationalProtocolStage=>({...scope,stageId:'stage'+i,seasonId:i<3?'2027':'2028',hostCountryCode:'KZ',kind:'REGULAR',revision:'2027-01-0'+i+'T12:00:00.000Z',startsAt:'2027-01-0'+i+'T08:00:00.000Z'});
const classes=['A','B'].map(classId=>({classId,name:'SPL '+classId,code:'SPL-'+classId,directionName:'SPL',unit:'DB' as const,approved:true}));
function fixture(tie=false):NationalProtocolHistoryEvidence{
 const rows=[
  [{classId:'A',person:'P',value:'100.000'},{classId:'A',person:'Q',value:'99.000'}],
  [{classId:'A',person:'R',value:'101.000'},{classId:'A',person:'Q',value:'97.000'},{classId:'B',person:'P',value:'80.000'},{classId:'B',person:'Q',value:'79.000'}],
  [{classId:'A',person:'P',value:tie?'100.000':'98.000'},{classId:'A',person:'S',value:'96.000'},{classId:'B',person:'R',value:'81.000'}]
 ];
 const publications:HistoricalProtocolEvidence[]=[],records:HistoricalNationalRecord[]=[],current=new Map<string,HistoricalProtocolResult>();let uid=1,op=1;
 const uuid=()=> '10000000-0000-4000-8000-'+(op++).toString(16).padStart(12,'0');
 for(const [index,entries] of rows.entries()){
  const ordinal=index+1,s=stage(ordinal),results:HistoricalProtocolResult[]=[],transitions:RecordTransition[]=[];
  const priorHistoryDigest=ordinal>2?verifyNationalOfficialChain({scope,publicationCount:index,publications,records,classes}).historyDigest:'';
  const place=new Map<string,number>();
  for(const entry of entries){
   const {classId,value,person}=entry,n=uid++,p=(place.get(classId)??0)+1;place.set(classId,p);
   const m={stageId:s.stageId,seasonId:s.seasonId,hostCountryCode:s.hostCountryCode,seriesCode:s.seriesCode,registrationClassId:'rc'+n,registrationId:'reg'+n,classId,value,unit:'DB' as const,receiptDigest:digest(n),admissionReceiptDigest:digest(n+5000),measurementOperationId:uuid(),verified:true,eligible:true};
   const old=current.get(classId),best=p===1&&(!old||Number(value)>Number(old.value));
   results.push({...m,resultId:'result'+n,participantId:person,carId:'car'+n,place:p,isBest:best,recordId:best?'record'+n:null});
  }
  for(const classId of [...new Set([...current.keys(),...results.map(r=>r.classId)])].sort()){
   const old=current.get(classId),next=results.find(z=>z.classId===classId&&z.place===1);
   if(next?.recordId){if(old){old.isBest=false;records.find(x=>x.recordId===old.recordId)!.isCurrent=false;}
    current.set(classId,next);records.push({recordId:next.recordId,resultId:next.resultId,stageId:next.stageId,seasonId:next.seasonId,seriesCode:next.seriesCode,classId,participantId:next.participantId,carId:next.carId,value:next.value,unit:next.unit,isCurrent:true,isManualOverride:false});
    transitions.push({classId,kind:old?'SUPERSEDE':'CREATE',oldRecordId:old?.recordId??null,oldResultId:old?.resultId??null,newRecordId:next.recordId,newResultId:next.resultId});
   }else{transitions.push({classId,kind:'RETAIN',oldRecordId:old!.recordId,oldResultId:old!.resultId,newRecordId:null,newResultId:null});}
  }
  const body={...scope,operationId:uuid(),stageId:s.stageId,seasonId:s.seasonId,closeOperationId:uuid(),calendarPublicationOperationId:uuid(),actorId:'partner',previousRevision:s.startsAt,revision:s.revision,grantOperationId:uuid(),grantReceiptDigest:digest(9001),legalEvidenceDigest:digest(9002),policyDigest:digest(9003),releaseSha:'b'.repeat(40),planDigest:digest(9004),results:results.map(z=>({resultId:z.resultId,registrationClassId:z.registrationClassId,measurementOperationId:z.measurementOperationId,receiptDigest:z.receiptDigest,admissionReceiptDigest:z.admissionReceiptDigest,place:z.place,recordId:z.recordId}))};
  const projections={stage:s,results,measurements:results.map(({resultId:_resultId,place:_place,isBest:_isBest,recordId:_recordId,participantId:_participantId,carId:_carId,...m})=>({...m}))};
  if(ordinal===1){const first:CountryFirstOfficialProtocolPublication={...body,receiptDigest:countryFirstOfficialProtocolReceiptHash(body)};publications.push({...projections,version:'FIRST',ordinal:1,receipt:first});}
  else{
   const prev=publications[index-1].receipt,secondBody={...body,priorOperationId:prev.operationId,priorReceiptDigest:prev.receiptDigest,transitions};
   if(ordinal===2){const r:SecondReceipt={...secondBody,receiptDigest:secondProtocolReceiptHash(secondBody)};publications.push({...projections,version:'SECOND',ordinal:2,receipt:r});}
   else{const r:SubsequentProtocolReceipt={...secondBody,ordinal,priorHistoryDigest,receiptDigest:subsequentProtocolReceiptHash({...secondBody,ordinal,priorHistoryDigest})};publications.push({...projections,version:'SUBSEQUENT',ordinal,receipt:r});}
  }
 }
 return {scope:{...scope},publicationCount:3,publications,records,classes:classes.map(c=>({...c}))};
}
const stageTarget={action:'ISSUE',participantId:'R',scope:'STAGE',stageId:'stage2',seasonId:null,sanctionId:null};
describe('national sanctions internal hypothesis only',()=>{
 it('excludes only the selected stage result and reports place and all-time candidate without rewriting history',()=>{
  const e=fixture(),before=JSON.stringify(e),p=planNationalSanctionImpact(e,stageTarget);
  expect(p.affectedResultIds).toEqual(['result3']);
  expect(p.stages).toEqual([{stageId:'stage2',seasonId:'2027',classId:'A',removedResultIds:['result3'],places:[{resultId:'result3',originalPlace:1,hypotheticalPlace:null,awardBoundaryChanged:true},{resultId:'result4',originalPlace:2,hypotheticalPlace:1,awardBoundaryChanged:true}]}]);
  expect(p.records).toEqual([{classId:'A',currentRecordId:'record3',currentResultId:'result3',retainedHistoricRecordIds:['record1','record3'],affectedRecordIds:['record3'],hypothesis:'UNIQUE_CANDIDATE',candidateResultIds:['result1']}]);
  expect(p).toMatchObject({readOnly:true,policyApproved:false,writeAuthorized:false,publicationAuthorized:false});
  expect(planNationalSanctionImpact(e,stageTarget)).toEqual(p);expect(JSON.stringify(e)).toBe(before);
 });
 it('keeps global vs season scopes separate even for same athlete',()=>{
  const e=fixture(),season=planNationalSanctionImpact(e,{...stageTarget,scope:'SEASON',stageId:null,seasonId:'2027'}),global=planNationalSanctionImpact(e,{...stageTarget,scope:'FORMAT',stageId:null});
  expect(season.affectedResultIds).toEqual(['result3']);expect(global.affectedResultIds).toEqual(['result3','result9']);
  expect(global.records).toContainEqual(expect.objectContaining({classId:'B',candidateResultIds:['result5'],hypothesis:'UNIQUE_CANDIDATE'}));
  expect(season.projectionDigest).not.toBe(global.projectionDigest);
 });
 it('never promotes an arbitrary tied record candidate across stages',()=>{
  const p=planNationalSanctionImpact(fixture(true),stageTarget);
  expect(p.records[0]).toMatchObject({hypothesis:'TIE_REQUIRES_POLICY',candidateResultIds:['result1','result7']});
 });
 it('retains a current record if unrelated to removed historical result',()=>{
  const p=planNationalSanctionImpact(fixture(),{...stageTarget,participantId:'P',stageId:'stage1'});
  expect(p.records[0]).toMatchObject({hypothesis:'UNCHANGED',candidateResultIds:['result3'],affectedRecordIds:['record1']});
 });
 it('preserves both current records when only lower-place results are selected',()=>{
  const e=fixture(); // class B appears in two stages; target Q removes only runner-up, not current
  const p=planNationalSanctionImpact(e,{...stageTarget,participantId:'Q',scope:'FORMAT',stageId:null});
  expect(p.records).toEqual(expect.arrayContaining([expect.objectContaining({classId:'A',hypothesis:'UNCHANGED'}),expect.objectContaining({classId:'B',hypothesis:'UNCHANGED'})]));
 });
 it('never infers restoration or rerank under inconsistent current authority/evidence',()=>{
  const e=fixture(),r=planNationalSanctionImpact(e,{...stageTarget,action:'REVOKE',sanctionId:'ban'});
  expect(r).toMatchObject({hypothesis:'NOT_EVALUATED',restorationRequiresIndependentSourceEvidence:true,stages:[{places:[],removedResultIds:[]}],records:[{hypothesis:'NOT_EVALUATED',candidateResultIds:[]}]});
  expect(planNationalSanctionImpact(e,stageTarget,false)).toMatchObject({hypothesis:'NOT_EVALUATED',stages:[{places:[]}],records:[{hypothesis:'NOT_EVALUATED'}]});
 });
 it('rechecks all immutable receipt/result rows and rejects foreign scope',()=>{
  const e=fixture();e.publications[0].results[0].value='150.000';
  expect(()=>planNationalSanctionImpact(e,stageTarget)).toThrow();
  expect(()=>planNationalSanctionImpact(fixture(),{...stageTarget,stageId:'foreign'})).toThrow();
  expect(()=>planNationalSanctionImpact(fixture(),{...stageTarget,scope:'SEASON',stageId:null,seasonId:'foreign'})).toThrow();
 });
 it.each([
  {...stageTarget, scope:'FORMAT'}, {...stageTarget,scope:'SEASON',stageId:null},
  {...stageTarget,scope:'GLOBAL'}, {...stageTarget,action:'REVOKE'},
  {...stageTarget,authorization:true},{...stageTarget,sanctionId:'ban'},
  {...stageTarget,participantId:'bad id'}, {...stageTarget,stageId:[]},
 ])('rejects malformed or over-authorizing selector %#',input=>expect(()=>readNationalSanctionTarget(input)).toThrow());
 it('does not execute malformed getter or proxy',()=>{
  let called=false;const getter={...stageTarget,get participantId(){called=true;return 'R';}};
  expect(()=>readNationalSanctionTarget(getter)).toThrow();expect(called).toBe(false);
  expect(()=>readNationalSanctionTarget(new Proxy(stageTarget,{}))).toThrow();
 });
});
