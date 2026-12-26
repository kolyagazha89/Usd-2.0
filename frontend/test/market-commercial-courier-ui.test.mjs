import {test} from 'node:test';
import assert from 'node:assert/strict';
import {commercialCourierState,commercialCourierWeights,commercialCourierTracking} from '../src/market/market-commercial-courier-model.ts';
import {custodyReadbackPath} from '../src/market/market-commercial-operator-actions-model.ts';
const actions={assemble:false,submit:false,reconcile:false,cancel:false,dispatch:false,requestWaybill:false,downloadWaybill:false,requestBarcode:false,downloadBarcode:false,returnIntake:false,returnRefusal:false};
const shipment={state:'CARRIER_CUSTODY_REVIEW',tracking:'00000000127',reviewCode:null,carrierState:'IN_TRANSIT',carrierStatusAt:null,carrierCheckedAt:null,dispatchedAt:null,confirmedRemoval:false,waybill:'NOT_REQUESTED',barcode:'READY_TO_CHECK'};
test('courier action panel only accepts explicit and safe server capability state',()=>{
 assert.deepEqual(commercialCourierState({shipment:null,actions:{...actions,assemble:true}}),{shipment:null,actions:{...actions,assemble:true,requestRefusal:false,requestFullCustomerReturn:false}});
 assert.equal(commercialCourierState({shipment:null,actions:{...actions,dispatch:true}}),null);
 assert.equal(commercialCourierState({shipment,actions:{...actions,dispatch:1}}),null);
 assert.equal(commercialCourierState({shipment:{...shipment,tracking:'bad'},actions}),null);
 assert.equal(commercialCourierState({shipment:{...shipment,state:'DISPATCHED'},actions:{...actions,dispatch:true}}),null);
 assert.ok(commercialCourierState({shipment,actions:{...actions,dispatch:true,downloadBarcode:true}}));
 assert.equal(commercialCourierState({shipment,actions:{...actions,downloadWaybill:true}}),null);
});
test('reverse requests are separate, fail closed on missing custody or already claimed operation',()=>{
 const transit={...shipment,state:'DISPATCHED',dispatchedAt:'2026-12-26T01:00:00Z'};
 assert.equal(commercialCourierState({shipment,actions:{...actions,requestRefusal:true}}),null);
 assert.equal(commercialCourierState({shipment:{...transit,refusalRequested:true},actions:{...actions,requestRefusal:true}}),null);
 assert.ok(commercialCourierState({shipment:transit,actions:{...actions,requestRefusal:true}})?.actions.requestRefusal);
 const delivered={...transit,state:'DELIVERED',carrierState:'DELIVERED'};
 assert.ok(commercialCourierState({shipment:delivered,actions:{...actions,requestFullCustomerReturn:true}})?.actions.requestFullCustomerReturn);
 assert.equal(commercialCourierState({shipment:{...delivered,clientReturnRequested:true},actions:{...actions,requestFullCustomerReturn:true}}),null);
 assert.equal(commercialCourierState({shipment:delivered,actions:{...actions,requestFullCustomerReturn:'yes'}}),null);
});
test('net grams and tracing preserve exact, bounded physical evidence',()=>{
 const lines=[{lineId:'a',quantity:2},{lineId:'b',quantity:1}];
 assert.deepEqual(commercialCourierWeights(lines,{a:'850',b:'250'}),[{lineId:'a',quantity:2,netWeightGrams:850},{lineId:'b',quantity:1,netWeightGrams:250}]);
 for(const a of ['','0','1.2','2e3','2000001','-12'])assert.equal(commercialCourierWeights(lines,{a,b:'2'}),null);
 assert.equal(commercialCourierWeights([{lineId:'a',quantity:26}],{a:'1'}),null);
 assert.equal(commercialCourierWeights(lines,{a:'1',b:'2',z:'3'}),null);
 assert.equal(commercialCourierTracking(' 00000123 '),'00000123');
 assert.equal(commercialCourierTracking('1234'),null);
 assert.equal(commercialCourierTracking('1234 56'),null);
});
test('carrier dispatch has a different exact physical request recovery path',()=>assert.equal(
 custodyReadbackPath({orderRef:'order',requestKey:'7b40ba05-6517-4b9d-a296-e633a7ef7614',action:'CARRIER_DISPATCH'}),
 '/market/admin/commercial/orders/order/delivery/requests/7b40ba05-6517-4b9d-a296-e633a7ef7614',
));
