import {describe,it,expect} from '@jest/globals';
import {randomUUID} from 'node:crypto';
import {readNextProtocolPolicy,nextProtocolPolicyDigest,readNextProtocolPublishInput,previewNextOfficialProtocol,NEXT_PROTOCOL_GATE,NEXT_PROTOCOL_RELEASE_SHA} from './country-subsequent-official-preparation';
const sha='a'.repeat(40),d='b'.repeat(64),policy={countryCode:'KZ',seriesCode:'KZ',rulesRevision:'revision',legalEvidenceDigest:d,priorPolicyDigest:d,reconciliationEvidenceDigest:d,mode:'SUBSEQUENT_REGULAR_NON_TIED_DB_MPS_ONLY'};
describe('separate subsequent protocol policy and CAS',()=>{
 it('pins its own reviewed policy mode and exact prior policy',()=>{
  const valid=readNextProtocolPolicy({releaseRevision:sha,countries:[policy]},sha)!;expect(valid).toEqual([policy]);expect(nextProtocolPolicyDigest(valid[0])).not.toBe(nextProtocolPolicyDigest({...valid[0],priorPolicyDigest:'c'.repeat(64)}));
  for(const p of [{...policy,mode:'SECOND_REGULAR_NON_TIED_DB_MPS_ONLY'},{...policy,priorPolicyDigest:null},{...policy,countryCode:'RU'}])expect(readNextProtocolPolicy({releaseRevision:sha,countries:[p]},sha)).toBeNull();
  expect(readNextProtocolPolicy({releaseRevision:sha,countries:[policy,policy]},sha)).toBeNull();
  expect(readNextProtocolPolicy({releaseRevision:'c'.repeat(40),countries:[policy]},sha)).toBeNull();
 });
 it('rejects caller-supplied graph/grants/extra keys and stale proof shape',()=>{
  const body={operationId:randomUUID(),expectedOrdinal:3,expectedStageRevision:'2027-01-01T10:00:00.000Z',expectedHeadDigest:d,expectedHistoryDigest:d,expectedPlanDigest:d,confirmed:true};
  expect(readNextProtocolPublishInput(body)).toEqual(body);
  for(const raw of [{...body,actorId:'fake'},{...body,confirmed:false},{...body,expectedHistoryDigest:'x'},{...body,expectedOrdinal:2},{...body,expectedOrdinal:33}])expect(()=>readNextProtocolPublishInput(raw)).toThrow();
 });
 it('default OFF before any DB access',async()=>{
  const old=process.env[NEXT_PROTOCOL_GATE],pin=process.env[NEXT_PROTOCOL_RELEASE_SHA];delete process.env[NEXT_PROTOCOL_GATE];delete process.env[NEXT_PROTOCOL_RELEASE_SHA];
  try{await expect(previewNextOfficialProtocol({$transaction:()=>{throw Error('DB access')}} as never,{} as never,'stage')).rejects.toMatchObject({status:503});}
  catch(e){expect(e).toMatchObject({status:503});}
  finally{if(old===undefined)delete process.env[NEXT_PROTOCOL_GATE];else process.env[NEXT_PROTOCOL_GATE]=old;if(pin===undefined)delete process.env[NEXT_PROTOCOL_RELEASE_SHA];else process.env[NEXT_PROTOCOL_RELEASE_SHA]=pin;}
 });
});
