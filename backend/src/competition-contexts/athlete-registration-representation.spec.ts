import {describe,expect,it} from '@jest/globals';
import {parseAthleteRepresentationCapturePolicy} from './athlete-registration-representation';
const release='a'.repeat(40);
const policy={version:1,releaseRevision:release,purpose:'PRIVATE_EVENT_REPRESENTATION_CAPTURE_ONLY',decision:'APPROVED',stageId:'stage',seasonId:'season',seasonYear:2027,seriesCode:'USD_KZ',hostCountryCode:'KZ',captureConsentVersion:'private-event-v1',privacyConsentVersion:'privacy-v1',retentionPolicyDigest:'b'.repeat(64)};
describe('separate historical representation capture policy, parser only',()=>{
 it('accepts only exact purpose/release/scope/retention reference',()=>{
  expect(parseAthleteRepresentationCapturePolicy(policy,release)).toEqual({stageId:'stage',seasonId:'season',seasonYear:2027,seriesCode:'USD_KZ',hostCountryCode:'KZ',captureConsentVersion:'private-event-v1',privacyConsentVersion:'privacy-v1',retentionPolicyDigest:'b'.repeat(64),releaseSha:release});
 });
 it('refuses qualification/publication masquerading as capture or unapproved/unknown policy',()=>{
  for(const p of [{...policy,purpose:'QUALIFICATION_REFERENCE'},{...policy,decision:'PENDING'},{...policy,qualificationAuthorized:true},{...policy,publicRepresentationAuthorized:true},{...policy,retentionPolicyDigest:''},{...policy,captureConsentVersion:''},{...policy,releaseRevision:'f'.repeat(40)},{...policy,seasonYear:0},{...policy,hostCountryCode:'RU'},{...policy,seriesCode:'INT'},{...policy,hostCountryCode:'ZZ'}])expect(parseAthleteRepresentationCapturePolicy(p,release)).toBeNull();
  expect(parseAthleteRepresentationCapturePolicy(policy,'development')).toBeNull();
 });
 it('does not execute getters or proxy traps or accept extra own descriptors',()=>{
  let accessed=0;
  const getter={...policy,get retentionPolicyDigest(){accessed++;return policy.retentionPolicyDigest;}};
  const proxy=new Proxy(policy,{get(){accessed++;throw Error('trap');}});
  expect(parseAthleteRepresentationCapturePolicy(getter,release)).toBeNull();expect(parseAthleteRepresentationCapturePolicy(proxy,release)).toBeNull();
  expect(parseAthleteRepresentationCapturePolicy({...policy,[Symbol('extra')]:true},release)).toBeNull();expect(accessed).toBe(0);
 });
});
