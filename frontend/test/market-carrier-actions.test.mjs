import test from 'node:test';import assert from 'node:assert/strict';import {parseActions} from '../src/market/market-carrier-actions.ts';
const id='order',doc='d12dd9e7-ce6b-475a-b35b-1625d8e09009',base={test:true,orderId:id,canCancel:true,canPrint:true,waybill:null,cancel:null};
test('actions parse only the current synthetic order and coherent carrier identities',()=>{
 assert.ok(parseActions(base,id));
 assert.ok(parseActions({...base,waybill:{kind:'WAYBILL',state:'ACCEPTED',documentId:doc}},id));
 assert.ok(parseActions({...base,canCancel:false,canPrint:false,cancel:{kind:'CANCEL',state:'CONFIRMED',documentId:null}},id));
 for(const x of [{...base,test:false},{...base,orderId:'elsewhere'},{...base,waybill:{kind:'WAYBILL',state:'UNKNOWN',documentId:doc}},
 {...base,waybill:{kind:'WAYBILL',state:'ACCEPTED',documentId:'javascript:'}},{...base,cancel:{kind:'CANCEL',state:'CONFIRMED',documentId:null}}])assert.equal(parseActions(x,id),null);
});
