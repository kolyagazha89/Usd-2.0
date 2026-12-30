import {describe,expect,it} from '@jest/globals';
import {compareNationalOfficialRecordPolicies as compare} from './national-official-record-policy';
const scope={seriesCode:'USD_BY',countryCode:'BY',classId:'spl',classCode:'SPL-1',className:'SPL class',directionName:'SPL',unit:'DB'};
const score=(id:string,value:string,patch:Record<string,unknown>={})=>({id,seriesCode:scope.seriesCode,classId:scope.classId,seasonId:'season',stageId:'stage',value,unit:'DB',stageDate:'2027-01-01T12:00:00.000Z',createdAt:'2027-01-01T12:01:00.000Z',canonical:true,registrationActive:true,isHistorical:false,verificationStatus:'NOT_REQUIRED',publishedEligible:true,formatBanned:false,seasonBanned:false,stageBanned:false,isBest:false,...patch});
const record=(id:string,resultId:string|null,patch:Record<string,unknown>={})=>({id,seriesCode:scope.seriesCode,classId:scope.classId,resultId,canonical:true,isCurrent:true,isManualOverride:false,refresh:false,...patch});
describe('national official record consensus comparison — never write authority',()=>{
 it('published and writer parity choose exact all-time pair; no actual authority',()=>{
  const result=compare(scope,[score('new','170.001'),score('old','170.000',{isBest:true})],[record('old-record','old')]);
  expect(result).toMatchObject({status:'HOLD',writeAuthorized:false,activationAuthorized:false,policyApproved:false,writerParity:{winnerId:'new'},publishedOnly:{winnerId:'new'},consensusOperations:[
   {kind:'CLEAR_CURRENT_RECORDS',ids:['old-record']},{kind:'CLEAR_BEST_RESULTS',ids:['old']},{kind:'SET_WINNER_RECORD_FROM_LOCKED_SOURCE',resultId:'new',recordId:null,manual:false},{kind:'SET_WINNER_BEST_RESULT',resultId:'new'}]});
 });
 it('unpublished higher winner must not suppress published current via guessed policy',()=>{
  const result=compare(scope,[score('unpublished','180',{publishedEligible:false}),score('published','170',{isBest:true})],[record('current','published')]);
  expect(result).toMatchObject({writerParity:{winnerId:'unpublished'},publishedOnly:{winnerId:'published'},consensusOperations:null});
  expect(result.blockers).toContain('PUBLICATION_POLICY_CHANGES_NET_STATE');
 });
 it('FORMAT scope sensitivity explicit, no national sanction policy inferred',()=>{
  const result=compare(scope,[score('global-ban','180',{formatBanned:true}),score('eligible','170')],[]);
  expect(result).toMatchObject({writerParity:{winnerId:'eligible'},publishedOnly:{winnerId:'eligible'},consensusOperations:null});
  expect(result.blockers).toContain('FORMAT_SCOPE_POLICY_CHANGES_NET_STATE');
 });
 it('active exact SEASON/STAGE ban, cancelled and unverified historical excluded; valid old imports remain',()=>{
  const result=compare(scope,[score('season-ban','190',{seasonBanned:true}),score('stage-ban','189',{stageBanned:true}),score('cancelled','188',{registrationActive:false}),score('unverified','187',{isHistorical:true,verificationStatus:'PENDING'}),score('verified','186',{isHistorical:true,verificationStatus:'VERIFIED'})],[]);
  expect(result.writerParity?.winnerId).toBe('verified');expect(result.consensusOperations).not.toBeNull();
 });
 it('uses decimal and stage/created tie keys; same last key preserves trusted DB ID order',()=>{
  const first=score('earlier','155.000',{stageDate:'2027-01-01T12:00:00.000Z'}),later=score('later','155',{stageDate:'2027-02-01T12:00:00.000Z'});
  expect(compare(scope,[first,later],[]).writerParity?.winnerId).toBe('earlier');
  expect(compare(scope,[later,first],[]).blockers).toContain('INCONSISTENT_PAIR');
  const sameDateEarly=score('created-first','155',{createdAt:'2027-01-01T12:00:00.000Z'}),sameDateLate=score('created-last','155',{createdAt:'2027-01-01T12:01:00.000Z'});
  expect(compare(scope,[sameDateEarly,sameDateLate],[]).writerParity?.winnerId).toBe('created-first');
  expect(compare(scope,[sameDateLate,sameDateEarly],[]).blockers).toContain('INCONSISTENT_PAIR');
  expect(compare(scope,[score('z-id','155'),score('a-id','155')],[]).writerParity?.winnerId).toBe('z-id');
 });
 it('keeps existing eligible manual override, never creates a new manual decision',()=>{
  const result=compare(scope,[score('automatic','180',{isBest:true}),score('manual','160')],[record('manual-record','manual',{isManualOverride:true,refresh:true})]);
  expect(result.consensusOperations).toEqual([{kind:'CLEAR_BEST_RESULTS',ids:['automatic']},{kind:'SET_WINNER_RECORD_FROM_LOCKED_SOURCE',resultId:'manual',recordId:'manual-record',manual:true},{kind:'SET_WINNER_BEST_RESULT',resultId:'manual'}]);
  const invalid=compare(scope,[score('automatic','180'),score('manual','160',{stageBanned:true})],[record('manual-record','manual',{isManualOverride:true})]);
  expect(invalid.writerParity?.winnerId).toBe('automatic');
  expect(invalid.consensusOperations?.[0]).toEqual({kind:'CLEAR_CURRENT_RECORDS',ids:['manual-record']});
  expect(compare(scope,[score('a','180'),score('b','170')],[record('r1','a',{isManualOverride:true}),record('r2','b',{isManualOverride:true})]).blockers).toContain('MULTIPLE_MANUAL_CURRENT_RECORDS');
 });
 it('no winner clears only known current/best, noncurrent history preserved; exact settled winner no-op',()=>{
  const result=compare(scope,[score('banned','180',{stageBanned:true,isBest:true})],[record('current','banned'),record('history',null,{isCurrent:false})]);
  expect(result.consensusOperations).toEqual([{kind:'CLEAR_CURRENT_RECORDS',ids:['current']},{kind:'CLEAR_BEST_RESULTS',ids:['banned']}]);
  expect(compare(scope,[score('winner','180',{isBest:true})],[record('current','winner')]).consensusOperations).toEqual([]);
  expect(compare(scope,[],[record('detached',null)]).blockers).toContain('DETACHED_CURRENT_REQUIRES_EXPLICIT_RECONCILIATION');
 });
 it('fails closed on BassRace, wrong series/class/unit, malformed or duplicate evidence',()=>{
  expect(compare({...scope,directionName:'BassRace'},[],[]).blockers).toContain('BASSRACE_NOT_RECORD_ELIGIBLE');
  for(const s of [{...scope,seriesCode:'RU'},{...scope,seriesCode:'INT'},{...scope,countryCode:'ZZ'}])expect(compare(s,[],[]).consensusOperations).toBeNull();
  for(const patch of [{seriesCode:'KZ'},{classId:'other'},{unit:'MPS'},{canonical:false},{value:'1.2345'},{verificationStatus:'REJECTED'}])expect(compare(scope,[score('bad','100',patch)],[]).consensusOperations).toBeNull();
  expect(compare(scope,[score('same','100'),score('same','100')],[]).consensusOperations).toBeNull();
  expect(compare(scope,[score('a','100')],[record('other','a',{seriesCode:'KZ'})]).consensusOperations).toBeNull();
  expect(compare(scope,[score('a','100')],[record('r1','a'),record('r2','a')]).consensusOperations).toBeNull();
 });
 it('does not execute getters/proxies or accept sparse/unbounded input',()=>{
  let called=false;const malformed=score('a','100');Object.defineProperty(malformed,'value',{get(){called=true;return '100';},enumerable:true});
  expect(compare(scope,[malformed],[]).consensusOperations).toBeNull();expect(called).toBe(false);
  expect(compare(scope,new Proxy([],{}),[]).consensusOperations).toBeNull();expect(compare(scope,Array(2),[]).consensusOperations).toBeNull();
  expect(compare(scope,Array.from({length:5001},()=>score('a','1')),[]).consensusOperations).toBeNull();
 });
});
