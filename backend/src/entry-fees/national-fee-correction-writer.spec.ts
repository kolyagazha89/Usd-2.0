import {readNationalFeeMutationInput,readNationalFeeMutationPolicy} from './national-fee-correction-writer';

const base={stageId:'stage',seasonId:'season',countryCode:'KZ',seriesCode:'KZ',registrationId:'reg',cycleId:'cycle',assessmentId:'fee',assessmentRevision:1,currencyCode:'KZT',currencyExponent:2,admissionReceiptDigest:'a'.repeat(64),expectedSnapshotDigest:'b'.repeat(64),operationId:'11111111-1111-4111-8111-111111111111',reason:'Synthetic explanation',confirmed:true};
const refund={...base,kind:'REFUND',originalCollectionId:'initial',amountMinor:'500',evidenceRef:'receipted-refund',tender:'BANK_TRANSFER',occurredAt:'2026-12-31T12:00:00.000Z'};
const policy={countryCode:'KZ',seriesCode:'KZ',legalEvidenceDigest:'a'.repeat(64),operationPolicyDigest:'c'.repeat(64),operations:['REFUND','CANCEL']};
const sha='e'.repeat(40);
describe('unmounted national mutation input and independent approval manifest',()=>{
 it('permits separate refund, accounting reversal and cancel requests, never card/online',()=>{
   expect(readNationalFeeMutationInput(refund)).toMatchObject({kind:'REFUND',tender:'BANK_TRANSFER'});
   expect(readNationalFeeMutationInput({...base,kind:'CORRECTION_REVERSAL',amountMinor:'1',originalCollectionId:'initial',evidenceRef:'correction'})).toMatchObject({kind:'CORRECTION_REVERSAL'});
   expect(readNationalFeeMutationInput({...base,kind:'CANCEL'})).toMatchObject({kind:'CANCEL'});
   for(const patch of [{tender:'CARD'},{tender:'OTHER'},{amountMinor:'0'},{amountMinor:'1.2'},{amountMinor:'9007199254740992'},{countryCode:'RU'},{seriesCode:'INT'},{currencyExponent:0},{confirmed:false},{reason:'\u202e'},{operationPolicyDigest:'f'.repeat(64)},{occurredAt:'2026-12-31T12:00:00Z'},{amountMinor:50}]){
    expect(()=>readNationalFeeMutationInput({...refund,...patch})).toThrow();
   }
   expect(()=>readNationalFeeMutationInput({...base,kind:'CANCEL',amountMinor:'1'})).toThrow();
 });
 it('does not trust arbitrary accessor or proxy values',()=>{
   const withGetter={...refund};Object.defineProperty(withGetter,'kind',{enumerable:true,get(){throw Error('must not evaluate');}});
   expect(()=>readNationalFeeMutationInput(withGetter)).toThrow('Укажите подтверждённую операцию');
   expect(()=>readNationalFeeMutationInput(new Proxy(refund,{}))).toThrow();
 });
 it('requires exact release and operation-specific independent approval, rejects fallback/duplicates',()=>{
   expect(readNationalFeeMutationPolicy({releaseRevision:sha,countries:[policy]},sha)).toEqual([policy]);
   for(const rows of [[{...policy,operationPolicyDigest:policy.legalEvidenceDigest}],[{...policy,operations:['CARD']}],[{...policy,operations:[]}],[{...policy,operations:['REFUND','REFUND']}],[policy,{...policy,seriesCode:'ALT'}],[policy,{...policy,countryCode:'BY'}],[{...policy,countryCode:'RU'}],[{...policy,seriesCode:'INT'}],[{...policy,unknown:true}]]){
    expect(readNationalFeeMutationPolicy({releaseRevision:sha,countries:rows},sha)).toBeNull();
   }
   expect(readNationalFeeMutationPolicy({releaseRevision:'f'.repeat(40),countries:[policy]},sha)).toBeNull();
 });
});
