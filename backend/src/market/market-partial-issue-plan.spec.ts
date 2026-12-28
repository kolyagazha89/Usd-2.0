import {ConflictException} from '@nestjs/common';
import type {LivePaymentIntent} from './provider-live/yookassa-live';
import {partialIssueAllocation} from './market-partial-issue-plan';

const original=[{id:'one',inventory:{skuId:'a'},quantity:3,priceMinor:199,subtotalMinor:597},
 {id:'two',inventory:{skuId:'b'},quantity:2,priceMinor:301,subtotalMinor:602}];
const snapshot={currency:'RUB',totalMinor:1199,goodsMinor:1199,feeMinor:0,receiving:{method:'PICKUP'},lines:[
 {kind:'PRODUCT',skuId:'a',paymentSubject:'commodity',marking:'NOT_REQUIRED',quantity:3,unitMinor:199,vatCode:1},
 {kind:'PRODUCT',skuId:'b',paymentSubject:'commodity',marking:'NOT_REQUIRED',quantity:2,unitMinor:301,vatCode:2},
]} as unknown as LivePaymentIntent;

describe('partial issue read-only allocation',()=>{
 it('reconciles exact money and per-line residuals from frozen SKU and VAT only',()=>{
  const result=partialIssueAllocation(snapshot,[...original].reverse(),[{lineId:'two',quantity:1},{lineId:'one',quantity:2}]);
  expect(result).toEqual({currency:'RUB',paidTotalMinor:1199,proposedPackageMinor:699,remainingPrepaymentMinor:500,lines:[
   {lineId:'one',originalQuantity:3,proposedQuantity:2,remainingQuantity:1,unitMinor:199,vatCode:1,proposedAmountMinor:398,remainingAmountMinor:199},
   {lineId:'two',originalQuantity:2,proposedQuantity:1,remainingQuantity:1,unitMinor:301,vatCode:2,proposedAmountMinor:301,remainingAmountMinor:301},
  ]});
  expect(partialIssueAllocation(snapshot,original,[{lineId:'one',quantity:1}]).lines[1]).toMatchObject({proposedQuantity:0,remainingQuantity:2});
 });
 it('rejects invalid or complete selections',()=>{
  for(const picked of [[],[{lineId:'one',quantity:4}],[{lineId:'one',quantity:0}],[{lineId:'one',quantity:0.5}],
   [{lineId:'one',quantity:1},{lineId:'one',quantity:1}],[{lineId:'none',quantity:1}],
   [{lineId:'one',quantity:3},{lineId:'two',quantity:2}]])
   expect(()=>partialIssueAllocation(snapshot,original,picked)).toThrow(ConflictException);
 });
 it('refuses inconsistent frozen fiscal lines, delivery, marked or unclassified items',()=>{
  for(const s of [{...snapshot,feeMinor:1},{...snapshot,currency:'USD'},
   {...snapshot,receiving:{method:'COURIER'}},{...snapshot,totalMinor:1200},
   {...snapshot,lines:[{...snapshot.lines[0],marking:'REQUIRED'},snapshot.lines[1]]},
   {...snapshot,lines:[{...snapshot.lines[0],marking:'UNCLASSIFIED'},snapshot.lines[1]]},
   {...snapshot,lines:[{...snapshot.lines[0],unitMinor:200},snapshot.lines[1]]},
   {...snapshot,lines:[{...snapshot.lines[0],vatCode:0},snapshot.lines[1]]},
  ])expect(()=>partialIssueAllocation(s as LivePaymentIntent,original,[{lineId:'one',quantity:1}])).toThrow(ConflictException);
 });
 it('refuses duplicate identities and tampered original lines',()=>{
  for(const rows of [[original[0],original[0]],[{...original[0],subtotalMinor:598},original[1]]])
   expect(()=>partialIssueAllocation(snapshot,rows,[{lineId:'one',quantity:1}])).toThrow(ConflictException);
 });
});
