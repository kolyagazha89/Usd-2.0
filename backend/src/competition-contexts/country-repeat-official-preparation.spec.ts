import {describe,it,expect} from '@jest/globals';
import {randomUUID} from 'node:crypto';
import {readSecondProtocolPolicy,secondProtocolPolicyDigest,secondProtocolPublishInput,previewSecondOfficialProtocol,REPEAT_PROTOCOL_GATE,REPEAT_PROTOCOL_RELEASE_SHA} from './country-repeat-official-preparation';
const sha='a'.repeat(40),d='b'.repeat(64),policy={countryCode:'KZ',seriesCode:'KZ',rulesRevision:'revision',legalEvidenceDigest:d,priorPolicyDigest:d,reconciliationEvidenceDigest:d,mode:'SECOND_REGULAR_NON_TIED_DB_MPS_ONLY'};
describe('second protocol policy and exact request',()=>{
 it('requires its own explicit reviewed policy with prior compatibility',()=>{
  expect(readSecondProtocolPolicy({releaseRevision:sha,countries:[policy]},sha)).toEqual([policy]);
  expect(readSecondProtocolPolicy({releaseRevision:sha,countries:[{...policy,mode:'FIRST_EVER_NON_TIED_DB_MPS_ONLY'}]},sha)).toBeNull();
  expect(readSecondProtocolPolicy({releaseRevision:sha,countries:[{...policy,priorPolicyDigest:null}]},sha)).toBeNull();
  expect(readSecondProtocolPolicy({releaseRevision:sha,countries:[policy,policy]},sha)).toBeNull();
  expect(readSecondProtocolPolicy({releaseRevision:'c'.repeat(40),countries:[policy]},sha)).toBeNull();
  const valid=readSecondProtocolPolicy({releaseRevision:sha,countries:[policy]},sha)![0];expect(secondProtocolPolicyDigest(valid)).not.toBe(secondProtocolPolicyDigest({...valid,priorPolicyDigest:'c'.repeat(64)}));
 });
 it('rejects caller-supplied graph/grants/extra keys and stale digest shape',()=>{
  const body={operationId:randomUUID(),expectedRevision:'2027-01-01T10:00:00.000Z',expectedPriorReceiptDigest:d,expectedPlanDigest:d,confirmed:true};
  expect(secondProtocolPublishInput(body)).toEqual(body);
  for(const raw of [{...body,actorId:'fake'},{...body,confirmed:false},{...body,expectedPriorReceiptDigest:'x'},{...body,expectedRevision:'2027-01-01'}])expect(()=>secondProtocolPublishInput(raw)).toThrow();
  expect(()=>secondProtocolPublishInput({...body,get expectedPlanDigest(){throw Error('must not execute');}})).toThrow();
 });
 it('default OFF before any DB access',async()=>{
  const old=process.env[REPEAT_PROTOCOL_GATE],pin=process.env[REPEAT_PROTOCOL_RELEASE_SHA];
  delete process.env[REPEAT_PROTOCOL_GATE];delete process.env[REPEAT_PROTOCOL_RELEASE_SHA];
  try{await expect(previewSecondOfficialProtocol({$transaction:()=>{throw Error('DB access')} } as never,{} as never,'stage')).rejects.toMatchObject({status:503});}
  finally{if(old===undefined)delete process.env[REPEAT_PROTOCOL_GATE];else process.env[REPEAT_PROTOCOL_GATE]=old;if(pin===undefined)delete process.env[REPEAT_PROTOCOL_RELEASE_SHA];else process.env[REPEAT_PROTOCOL_RELEASE_SHA]=pin;}
 });
});
