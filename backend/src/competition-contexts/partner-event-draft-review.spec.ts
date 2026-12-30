import {randomUUID} from 'node:crypto';
import {describe,expect,it} from '@jest/globals';
import {readPartnerReviewFilter,readPartnerReviewInput} from './partner-event-draft-review';
const input={operationId:randomUUID(),expectedRevision:randomUUID(),expectedReceiptDigest:'a'.repeat(64),expectedCountryCode:'BY',expectedSeriesCode:'USD_BY',expectedSeasonId:'season',decision:'REJECTED',reason:'Reason'};
describe('central partner review boundary',()=>{
 it('accepts only exact scope and terminal decision',()=>{expect(readPartnerReviewInput(input)).toMatchObject({countryCode:'BY',decision:'REJECTED',reason:'Reason'});for(const patch of [{stageId:'other'},{expectedCountryCode:'RU'},{expectedSeriesCode:'INT'},{reason:null},{decision:{toString:()=> 'REJECTED'}},{decision:'PUBLISHED'},{expectedRevision:'bad'}])expect(()=>readPartnerReviewInput({...input,...patch})).toThrow();});
 it('filter cursor is tied to exact scope/status and strict format',()=>{const f={countryCode:'BY',seriesCode:'USD_BY',seasonId:'season',status:'PENDING'};const cursor=Buffer.from(JSON.stringify({scope:{countryCode:'BY',seriesCode:'USD_BY',seasonId:'season'},status:'PENDING',updatedAt:'2026-01-01T00:00:00.000Z',id:randomUUID()})).toString('base64url');expect(readPartnerReviewFilter({...f,cursor}).cursor).not.toBeNull();for(const patch of [{cursor:'bad'},{countryCode:'RU'},{seasonId:'other',cursor},{status:'ALL',cursor},{limit:100}])expect(()=>readPartnerReviewFilter({...f,...patch})).toThrow();});
});
