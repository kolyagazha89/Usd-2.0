import test from 'node:test';
import assert from 'node:assert/strict';
import {providerOperations,providerRefund,providerShipment,coherentSnapshot,canOperatorAct,shipmentCandidate} from '../src/market/market-operator-provider-model.ts';
const orderId='order-fixture';
const read={test:true,orderId,state:'TEST_PAID',providerOrder:true,cdekOrder:true,refund:{available:true,existing:false,version:2,totalMinor:180000},shipment:{available:true,existing:false,version:2}};
const rRead={test:true,currency:'RUB',totalMinor:180000,state:'SUCCEEDED',fiscalState:'REGISTERED',applied:false};
const hRead={test:true,orderId,sellerReference:'USDT-'+'a'.repeat(32),providerId:null,trackingNumber:null,carrierState:null,carrierStatus:null,observedAt:null,state:'UNKNOWN'};
test('only exact test capability enables operations; missing/legacy/malformed/foreign replies fail closed',()=>{
 const cap=providerOperations(read,orderId);
 assert.ok(cap);assert.equal(canOperatorAct({capability:cap,refund:null,shipment:null},'refund-start'),true);
 assert.equal(canOperatorAct({capability:cap,refund:null,shipment:null},'shipment-start'),true);
 for(const a of [
  {},{...read,test:false},{...read,orderId:'other'},{...read,state:'HELD'},{...read,providerOrder:false},
  {...read,cdekOrder:false},{...read,refund:{...read.refund,available:'true'}},
  {...read,refund:{...read.refund,available:true,existing:true}},
  {...read,refund:{...read.refund,version:0}},{...read,refund:{...read.refund,totalMinor:0}},
  {...read,refund:{...read.refund,existing:true,available:false}},
  {...read,refund:{...read.refund,existing:true,available:false},shipment:{...read.shipment,existing:true,available:false}},
 ])assert.equal(providerOperations(a,orderId),null);
 assert.ok(providerOperations({...read,refund:null,shipment:null},orderId));
});
test('refund must match expected sum and registered receipt; applied only after confirmed cancellation',()=>{
 assert.ok(providerRefund(rRead,180000));
 for(const a of [{...rRead,currency:'USD'},{...rRead,totalMinor:179999},{...rRead,test:false},{...rRead,applied:true,fiscalState:'AWAITING'}])assert.equal(providerRefund(a,180000),null);
 const cap=providerOperations({...read,refund:{...read.refund,available:false,existing:true},shipment:{...read.shipment,available:false}},orderId);
 const snap={capability:cap,refund:providerRefund(rRead,180000),shipment:null};
 assert.ok(coherentSnapshot(snap));assert.ok(canOperatorAct(snap,'refund-apply'));assert.ok(!canOperatorAct(snap,'shipment-start'));assert.ok(!canOperatorAct(snap,'refund-start'));
 assert.ok(!canOperatorAct({...snap,refund:{...snap.refund,fiscalState:'AWAITING'}},'refund-apply'));
 assert.ok(!coherentSnapshot({...snap,refund:{...snap.refund,applied:true}}));
 assert.ok(!coherentSnapshot({capability:providerOperations(read,orderId),refund:null,shipment:null},snap));
});
test('lost shipment acknowledgement has a recoverable durable reference, not a second start; tracking requires proof fields',()=>{
 const cap=providerOperations({...read,refund:{...read.refund,available:false},shipment:{...read.shipment,available:false,existing:true}},orderId);
 const snap={capability:cap,refund:null,shipment:providerShipment(hRead,orderId)};
 assert.ok(coherentSnapshot(snap));assert.ok(canOperatorAct(snap,'shipment-reconcile'));assert.ok(!canOperatorAct(snap,'shipment-start'));assert.ok(!canOperatorAct(snap,'refund-start'));
 for(const a of [{...hRead,orderId:'other'},{...hRead,sellerReference:'other'},{...hRead,state:'TRACKING'},{...hRead,providerId:'invalid'}])assert.equal(providerShipment(a,orderId),null);
 const tracked={...hRead,state:'TRACKING',providerId:'dd0e8058-f1a1-4ffe-bd27-3966e9a59625',trackingNumber:'123456789',carrierState:'IN_TRANSIT',observedAt:'2026-12-24T07:00:00.000Z'};
 assert.ok(shipmentCandidate(tracked.providerId));assert.ok(providerShipment(tracked,orderId));
 assert.ok(!coherentSnapshot({capability:providerOperations(read,orderId),refund:null,shipment:null},snap));
});

test('already applied refund can be flagged for later manual review, without reopening cancellation',()=>{
 const raw={test:true,state:'REVIEW',fiscalState:'REVIEW',totalMinor:227010,currency:'RUB',applied:true};
 const parsed=providerRefund(raw,227010);assert.ok(parsed?.applied);assert.equal(parsed.state,'REVIEW');
 const c=providerOperations({test:true,orderId:'review-order',state:'CANCELLED',providerOrder:true,cdekOrder:false,refund:{available:false,existing:true,version:1,totalMinor:227010},shipment:null},'review-order');
 assert.ok(c);const s={capability:c,refund:parsed,shipment:null};assert.equal(coherentSnapshot(s),true);assert.equal(canOperatorAct(s,'refund-apply'),false);assert.equal(canOperatorAct(s,'refund-reconcile'),true);
});

test('confirmed CDEK cancellation permits one full refund, but contradictory or missing proof never releases stock',()=>{
 const shp={...hRead,providerId:'eaa96c7c-de98-47da-9a7e-2ad5bd10842a',trackingNumber:'1234567890',carrierState:'UNKNOWN',carrierStatus:'REMOVED',observedAt:'2026-12-24T10:00:00Z',state:'TRACKING'};
 const v={...read,shipment:{...read.shipment,available:false,existing:true},refund:{...read.refund,carrierCancellation:'CONFIRMED'}};
 const cap=providerOperations(v,orderId), h=providerShipment(shp,orderId);
 assert.ok(cap);assert.ok(canOperatorAct({capability:cap,refund:null,shipment:h},'refund-start'));
 const existing={...v,refund:{...v.refund,available:false,existing:true}};
 const snap={capability:providerOperations(existing,orderId),refund:providerRefund(rRead,180000),shipment:h};
 assert.ok(coherentSnapshot(snap));assert.ok(canOperatorAct(snap,'refund-apply'));
 const review={...snap,capability:providerOperations({...existing,refund:{...existing.refund,carrierCancellation:'BLOCKED'}},orderId),shipment:{...h,state:'REVIEW'}};
 assert.ok(coherentSnapshot(review));assert.ok(canOperatorAct(review,'refund-reconcile'));assert.ok(!canOperatorAct(review,'refund-apply'));assert.ok(!canOperatorAct(review,'shipment-start'));
 assert.equal(providerOperations({...v,refund:{...v.refund,carrierCancellation:'BLOCKED'}},orderId),null);
});
