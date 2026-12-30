import {jest} from '@jest/globals';
import {assertRawStageMutationAllowed,assertFreshRawStageMutationAllowed,lockRawMutationStages} from './entry-fee-mutation-guard';

const original={gate:process.env.USD_ENTRY_FEES_ENABLED,lan:process.env.USD_VENUE_LAN_MODE};
afterEach(()=>{
 if(original.gate===undefined)delete process.env.USD_ENTRY_FEES_ENABLED;else process.env.USD_ENTRY_FEES_ENABLED=original.gate;
 if(original.lan===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=original.lan;
});
function tx(){
 return {
 $executeRaw:jest.fn<any>().mockResolvedValue(0),
 $queryRaw:jest.fn<any>().mockResolvedValue([{status:'PUBLISHED',seasonStatus:'ACTIVE',hostCountryCode:'RU'}]),
 entryFeeParticipationCycle:{findFirst:jest.fn<any>().mockResolvedValue(null)},
 stageEntryFeeTariffCurrent:{findUnique:jest.fn<any>().mockResolvedValue(null)},
 countryEntryFeeTariffCurrent:{findUnique:jest.fn<any>().mockResolvedValue(null)},
 } as any;
}
it('guards historical fee cycle regardless of readiness and does not infer a debt',async()=>{
 delete process.env.USD_ENTRY_FEES_ENABLED;delete process.env.USD_VENUE_LAN_MODE;
 const db=tx();db.entryFeeParticipationCycle.findFirst.mockResolvedValue({id:'closed-cycle'});
 await expect(assertRawStageMutationAllowed(db,'exact-stage')).rejects.toMatchObject({response:{code:'FEE_STAGE_MUTATION_PROTECTED'}});
 expect(db.entryFeeParticipationCycle.findFirst).toHaveBeenCalledWith({where:{stageId:'exact-stage'},select:{id:true}});
 expect(db.$queryRaw).not.toHaveBeenCalled();
});
it('does not alter unsigned historical/non-fee behavior when readiness is off',async()=>{
 delete process.env.USD_ENTRY_FEES_ENABLED;delete process.env.USD_VENUE_LAN_MODE;
 const db=tx();
 await expect(assertRawStageMutationAllowed(db,'historic')).resolves.toBeUndefined();
 expect(db.$queryRaw).not.toHaveBeenCalled();expect(db.countryEntryFeeTariffCurrent.findUnique).not.toHaveBeenCalled();
});
it.each(['country','stage'])('blocks live stage raw mutation when %s tariff current exists, after actual stage/country locks',async scope=>{
 process.env.USD_ENTRY_FEES_ENABLED='1';delete process.env.USD_VENUE_LAN_MODE;
 const db=tx();
 (scope==='country'?db.countryEntryFeeTariffCurrent:db.stageEntryFeeTariffCurrent).findUnique.mockResolvedValue({id:'configured'});
 await expect(assertRawStageMutationAllowed(db,'live')).rejects.toMatchObject({response:{code:'FEE_STAGE_MUTATION_PROTECTED'}});
 expect(String(db.$queryRaw.mock.calls[0][0])).toContain('FOR SHARE OF st,se');
 expect(String(db.$queryRaw.mock.calls[1][0])).toContain('"Country"');
 expect(db.stageEntryFeeTariffCurrent.findUnique.mock.invocationCallOrder[0]).toBeGreaterThan(db.$queryRaw.mock.invocationCallOrder[1]);
});
it('permits archived non-fee stage while readiness is on even with country tariffs',async()=>{
 process.env.USD_ENTRY_FEES_ENABLED='1';delete process.env.USD_VENUE_LAN_MODE;
 const db=tx();db.$queryRaw.mockResolvedValue([{status:'COMPLETED',seasonStatus:'ARCHIVED',hostCountryCode:'RU'}]);db.countryEntryFeeTariffCurrent.findUnique.mockResolvedValue({countryCode:'RU'});
 await expect(assertRawStageMutationAllowed(db,'old')).resolves.toBeUndefined();
 expect(db.countryEntryFeeTariffCurrent.findUnique).not.toHaveBeenCalled();
});
it('fresh independent snapshot rejects cycle that appeared during SERIALIZABLE mutex wait',async()=>{
 delete process.env.USD_ENTRY_FEES_ENABLED;delete process.env.USD_VENUE_LAN_MODE;
 const outer=tx(),fresh=tx();fresh.entryFeeParticipationCycle.findFirst.mockResolvedValue({id:'new-cycle'});
 const db={$transaction:jest.fn<any>(async fn=>fn(fresh))};
 await lockRawMutationStages(outer,['z','a','z']);
 expect(outer.$executeRaw.mock.calls.map((call:any)=>call[1])).toEqual(['a','z']);
 await expect(assertFreshRawStageMutationAllowed(db as any,outer,'z')).rejects.toMatchObject({response:{code:'FEE_STAGE_MUTATION_PROTECTED'}});
 expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function),expect.objectContaining({isolationLevel:'ReadCommitted'}));
 expect(fresh.entryFeeParticipationCycle.findFirst).toHaveBeenCalledTimes(1);
});
it('keeps signed LAN v1 independent of central ledger/table schema',async()=>{
 process.env.USD_ENTRY_FEES_ENABLED='1';process.env.USD_VENUE_LAN_MODE='true';
 const db=tx();await expect(assertRawStageMutationAllowed(db,'venue')).resolves.toBeUndefined();
 expect(db.entryFeeParticipationCycle.findFirst).not.toHaveBeenCalled();expect(db.$queryRaw).not.toHaveBeenCalled();
});
