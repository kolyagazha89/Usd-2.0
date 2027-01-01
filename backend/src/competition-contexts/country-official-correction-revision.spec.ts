import {jest} from '@jest/globals';
import {randomUUID} from 'node:crypto';
import {correctionDossierPolicyDigest,readCorrectionRevisionCommand,readCorrectionRevisionPolicy} from './country-official-correction-revision';
const h='a'.repeat(64), rev='b'.repeat(40);
const hypothesis={resultId:'fixture-result',expectedPublicationDigest:h,expectedHeadDigest:h,expectedHistoryDigest:h,expectedMeasurementDigest:h,proposedValue:'120.000',proposalEvidenceDigest:h};
const command={operationId:randomUUID(),action:'PROPOSE',expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,proposalOperationId:null,reason:'Сверка измерения',expectedPlanDigest:h,hypothesis};
const p={countryCode:'BY',seriesCode:'USD_BY',rulesRevision:'fixture',legalEvidenceDigest:h,policyEvidenceDigest:h,approvalMode:'SAME_COUNTRY_PARTNER' as const};
describe('country correction dossier strict contracts',()=>{
 it('permits a single explicitly configured partner and binds the choice',()=>{
  expect(readCorrectionRevisionPolicy({releaseRevision:rev,countries:[p]},rev)).toEqual([p]);
  const distinct={...p,approvalMode:'DISTINCT_COUNTRY_PARTNER' as const};
  expect(readCorrectionRevisionPolicy({releaseRevision:rev,countries:[distinct]},rev)).toEqual([distinct]);
  expect(correctionDossierPolicyDigest(p,'v','doc')).not.toBe(correctionDossierPolicyDigest(distinct,'v','doc'));
 });
 it.each([
  {...p,approvalMode:undefined},{...p,countryCode:'RU'},{...p,seriesCode:'INT'},{...p,policyEvidenceDigest:'bad'},{...p,role:'admin'}
 ])('rejects invalid policy %j',bad=>expect(readCorrectionRevisionPolicy({releaseRevision:rev,countries:[bad]},rev)).toBeNull());
 it('rejects duplicate countries and nonmatching release',()=>{
  expect(readCorrectionRevisionPolicy({releaseRevision:rev,countries:[p,{...p,seriesCode:'OTHER'}]},rev)).toBeNull();
  expect(readCorrectionRevisionPolicy({releaseRevision:'c'.repeat(40),countries:[p]},rev)).toBeNull();
 });
 it('accepts only exact command and approval predecessor',()=>{
  expect(readCorrectionRevisionCommand(command)).toEqual(command);
  const a={...command,operationId:randomUUID(),action:'APPROVE',expectedGeneration:1,previousOperationId:command.operationId,previousReceiptDigest:h,proposalOperationId:command.operationId};
  expect(readCorrectionRevisionCommand(a)).toEqual(a);
  expect(()=>readCorrectionRevisionCommand({...a,proposalOperationId:randomUUID()})).toThrow();
 });
 it.each([
  {...command,reason:''},{...command,reason:' x '},{...command,reason:'a\n'},{...command,reason:'a'.repeat(241)},{...command,reason:'\ud800'},
  {...command,expectedGeneration:128},{...command,previousReceiptDigest:h},{...command,action:'PUBLISH'},{...command,actorId:'fake'},{...command,hypothesis:{...hypothesis,rank:1}}
 ])('rejects invalid command %j',bad=>expect(()=>readCorrectionRevisionCommand(bad)).toThrow());
 it('does not execute getters',()=>{
  const getter=jest.fn(()=>command.reason),bad={...command};Object.defineProperty(bad,'reason',{get:getter,enumerable:true});
  expect(()=>readCorrectionRevisionCommand(bad)).toThrow();expect(getter).not.toHaveBeenCalled();
 });
});
