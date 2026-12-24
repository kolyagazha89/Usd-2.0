import {settlementRange,settlementTotals} from './market-settlement-policy';

describe('Market synthetic reconciliation',()=>{
 it('uses inclusive Moscow dates, the corresponding UTC range, and explicit failure for impossible dates',()=>{
  const today=new Date('2026-12-13T21:16:00Z');
  expect(settlementRange(undefined,undefined,today).to).toBe('2026-12-14');
  const scope=settlementRange('2026-12-13','2026-12-14',today);
  expect(scope.days).toBe(2);
  expect(scope.start.toISOString()).toBe('2026-12-12T21:00:00.000Z');
  expect(scope.stop.toISOString()).toBe('2026-12-14T21:00:00.000Z');
  expect(()=>settlementRange('2026-02-31','2026-03-03',today)).toThrow('дат');
  expect(()=>settlementRange('2026-12-14','2026-12-13',today)).toThrow('дат');
  expect(()=>settlementRange('2026-01-01','2026-12-14',today)).toThrow('92');
  expect(()=>settlementRange('2026-12-13','2026-12-15',today)).toThrow('будущ');
 });
 it('never counts declines as sales and keeps refunds separate from their original (possibly older) payment',()=>{
  expect(settlementTotals([{approved:2,declined:19,grossMinor:100000,refunds:1,refundMinor:23000}]))
   .toEqual({approved:2,declined:19,grossMinor:100000,refunds:1,refundMinor:23000,cancellations:0,cancelMinor:0,netTestMinor:77000,meanMinor:50000});
  expect(settlementTotals([{approved:0,declined:1,grossMinor:0,refunds:1,refundMinor:900}]).netTestMinor).toBe(-900);
  expect(settlementTotals([{approved:0,declined:0,grossMinor:0,refunds:0,refundMinor:0,cancellations:1,cancelMinor:29000}]).netTestMinor).toBe(-29000);
  expect(settlementTotals([]).meanMinor).toBe(null);
 });
});
