import test from 'node:test';
import assert from 'node:assert/strict';
import {feeSelection,readFeeQuote,feeQuoteDigest,feeSummaryView} from '../src/participant/entry-fee-view.ts';
const selection=feeSelection('stage','car',['b','a','b']);
const quote={version:1,stageId:'stage',seasonId:'season',carId:'car',seriesCode:'KZ',hostCountryCode:'KZ',currency:{code:'KZT',exponent:2},classIds:['a','b'],lines:[{kind:'BASE',quantity:1,unitMinor:'500000',totalMinor:'500000'},{kind:'ADDITIONAL_CLASS',quantity:1,unitMinor:'200000',totalMinor:'200000'}],totalMinor:'700000',status:'PAYMENT_REQUIRED',digest:'a'.repeat(64)};
test('quote binds exact normalized stage car classes and only server digest is used',()=>{
 assert.deepEqual(selection,{stageId:'stage',carId:'car',classIds:['a','b']});
 const result=readFeeQuote({status:'QUOTED',quote},selection);assert.equal(result.kind,'quoted');assert.equal(feeQuoteDigest(result),'a'.repeat(64));
 assert.equal(readFeeQuote({status:'QUOTED',quote:{...quote,carId:'other'}},selection).kind,'error');
 assert.equal(readFeeQuote({status:'QUOTED',quote:{...quote,classIds:['a']}},selection).kind,'error');
 assert.equal(readFeeQuote({status:'QUOTED',quote:{...quote,digest:'INVALID'}},selection).kind,'error');
 assert.equal(readFeeQuote({status:'QUOTED',quote:{...quote,totalMinor:700000}},selection).kind,'error');
 assert.equal(readFeeQuote({status:'DISABLED'},selection).kind,'disabled');assert.equal(feeQuoteDigest({kind:'disabled'}),undefined);
 assert.equal(readFeeQuote({status:'DISABLED',quote},selection).kind,'error');assert.equal(feeSelection('','car',['a']),null);
});
test('quote zero vs positive and exact arithmetic, not float',()=>{
 const zero={...quote,totalMinor:'0',status:'NO_PAYMENT_REQUIRED',lines:quote.lines.map(line=>({...line,unitMinor:'0',totalMinor:'0'}))};
 assert.equal(readFeeQuote({status:'QUOTED',quote:zero},selection).kind,'quoted');
 assert.equal(readFeeQuote({status:'QUOTED',quote:{...zero,status:'PAYMENT_REQUIRED'}},selection).kind,'error');
 assert.equal(readFeeQuote({status:'QUOTED',quote:{...quote,totalMinor:'700001'}},selection).kind,'error');
});
test('own fee summary uses real authority, never inspection status',()=>{
 assert.equal(feeSummaryView(undefined).label,'Нет подтверждённых данных об оплате');
 const raw={status:'PARTIALLY_PAID',cycleStatus:'ACTIVE',currencyCode:'RUB',currencyExponent:2,assessedMinor:'200000',collectedMinor:'50000',dueMinor:'150000',creditMinor:'0'};
 const view=feeSummaryView(raw);assert.equal(view.label,'Частично оплачено');assert.match(view.due,/1\s500,00 RUB/);
 assert.equal(feeSummaryView({...raw,status:'PAID',dueMinor:'0',collectedMinor:'200000'}).label,'Оплачено');
 assert.equal(feeSummaryView({...raw,status:'PAID'}).label,'Нет подтверждённых данных об оплате');
 assert.equal(feeSummaryView({...raw,status:'UNKNOWN'}).due,undefined);
 for(const cycleStatus of [undefined,'unknown']){const invalid=feeSummaryView({...raw,cycleStatus});assert.equal(invalid.label,'Нет подтверждённых данных об оплате');assert.equal(invalid.due,undefined);}
 const closed=feeSummaryView({...raw,cycleStatus:'CANCELLED'});assert.equal(closed.label,'Расчёт закрыт');assert.equal(closed.due,undefined);assert.doesNotMatch(closed.hint,/Оплата на инспекции/);
});
