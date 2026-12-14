import {orderBoardProgress,orderBoardPrefix,returnBoardTotals} from './market-order-board-policy';

const row={state:'TEST_PAID',method:'EVENT',shipment:null,localHold:false,issued:false,lines:[{quantity:2,issuedQuantity:0}]};
describe('Market order board',()=>{
 it('shows fulfillment independently of payment and preserves exact partial quantities',()=>{
  expect(orderBoardProgress({...row,state:'HELD'})).toEqual({status:'NOT_READY',handed:0,total:2});
  expect(orderBoardProgress(row)).toEqual({status:'AT_POINT',handed:0,total:2});
  expect(orderBoardProgress({...row,localHold:true}).status).toBe('AT_TERMINAL');
  expect(orderBoardProgress({...row,lines:[{quantity:2,issuedQuantity:1}]})).toEqual({status:'PARTIAL',handed:1,total:2});
  expect(orderBoardProgress({...row,issued:true,lines:[{quantity:2,issuedQuantity:2}]})).toEqual({status:'ISSUED',handed:2,total:2});
  expect(orderBoardProgress({...row,method:'COURIER',shipment:'SENT'})).toEqual({status:'SENT',handed:0,total:2});
  expect(orderBoardProgress({...row,method:'COURIER',shipment:'DELIVERED',lines:[{quantity:2,issuedQuantity:2}]})).toEqual({status:'DELIVERED',handed:2,total:2});
 });
 it('uses only short public order references, with no contact search',()=>{
  expect(orderBoardPrefix(' 1AB2 ')).toBe('1ab2');
  expect(orderBoardPrefix('')).toBe('');
  expect(()=>orderBoardPrefix('email@example.invalid')).toThrow('номер');
  expect(()=>orderBoardPrefix('123')).toThrow('номер');
 });
 it('reports pending, posted and denied returns separately from delivery',()=>{
  expect(returnBoardTotals(['REQUESTED','QUARANTINED','TEST_REFUNDED','REJECTED','REQUESTED']))
   .toEqual({pending:3,posted:1,denied:1});
 });
});
