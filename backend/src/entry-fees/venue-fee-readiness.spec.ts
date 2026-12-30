import {jest} from '@jest/globals';
import {assertEntryFeeVenueReady,assertVenueV1ExportAllowed} from './venue-fee-readiness';
const stage='stage-1';
const db=(blocked:boolean)=>({$queryRaw:jest.fn<any>().mockResolvedValue([{blocked}])});
describe('central entry fee v1 incompatibility',()=>{
 it('does not read fee/grant tables from LAN v1 or disabled fee acceptance',async()=>{
   const prisma=db(true);
   await assertEntryFeeVenueReady(prisma as never,stage,{});
   await assertEntryFeeVenueReady(prisma as never,stage,{USD_ENTRY_FEES_ENABLED:'1',USD_VENUE_LAN_MODE:'true'});
   await expect(assertVenueV1ExportAllowed(prisma as never,stage,{USD_VENUE_LAN_MODE:'true'})).rejects.toMatchObject({status:403});
   expect(prisma.$queryRaw).not.toHaveBeenCalled();
 });
 it('blocks new v1 package globally with gate on, even if stage has no cycle',async()=>{
   const prisma=db(false);
   await expect(assertVenueV1ExportAllowed(prisma as never,stage,{USD_ENTRY_FEES_ENABLED:'1'})).rejects.toMatchObject({status:409});
   expect(prisma.$queryRaw).not.toHaveBeenCalled();
 });
 it('blocks a fee-backed stage even after gate off and checks only exact stage',async()=>{
   const prisma=db(true);
   await expect(assertVenueV1ExportAllowed(prisma as never,stage,{})).rejects.toMatchObject({status:409});
   expect(prisma.$queryRaw.mock.calls[0][1]).toBe(stage);
   expect((prisma.$queryRaw.mock.calls[0][0] as TemplateStringsArray).join('?')).toContain('"EntryFeeParticipationCycle"');
   await expect(assertVenueV1ExportAllowed(db(false) as never,stage,{})).resolves.toBeUndefined();
 });
 it('blocks unresolved legacy grant/review, not just unexpired grant',async()=>{
   const prisma=db(true);
   await expect(assertEntryFeeVenueReady(prisma as never,stage,{USD_ENTRY_FEES_ENABLED:'1'})).rejects.toMatchObject({status:409,response:{code:'FEE_VENUE_RECONCILIATION_REQUIRED'}});
   const sql=(prisma.$queryRaw.mock.calls[0][0] as TemplateStringsArray).join('?');
   expect(sql).toContain('"VenueSyncAuthorization"');expect(sql).toContain('"VenueReturnReview"');expect(sql).not.toContain('"expiresAt"');
   expect(sql).toContain('VENUE_UNUSED_GRANT_CLOSED');expect(sql).toContain('noLocalDataConfirmed');
   expect(prisma.$queryRaw.mock.calls[0].slice(1)).toEqual([stage,stage,stage]);
   await expect(assertEntryFeeVenueReady(db(false) as never,stage,{USD_ENTRY_FEES_ENABLED:'1'})).resolves.toBeUndefined();
 });
});
