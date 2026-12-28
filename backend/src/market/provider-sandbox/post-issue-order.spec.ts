import {fullIssueBatches} from './post-issue-order';
const op1='11111111-1111-4111-8111-111111111111',op2='22222222-2222-4222-8222-222222222222';
const move=(inventoryId:string,operationKey:string,quantity:number)=>({
 inventoryId,operationKey,kind:'ISSUE' as const,onHandDelta:-quantity,reservedDelta:-quantity,
});
const line=(inventoryId:string,quantity:number,issuedQuantity=quantity)=>({inventoryId,quantity,issuedQuantity});
describe('split settlement admission',()=>{
 it('groups same transaction across SKU rows, does not collapse separate issues, ignores row retrieval order',()=>{
  const lines=[line('a',2),line('b',1)];
  const movements=[move('a',op2,1),move('b',op1,1),move('a',op1,1)];
  expect(fullIssueBatches({lines,movements})).toEqual({groups:[
   {operationKey:op1,items:[{inventoryId:'a',quantity:1},{inventoryId:'b',quantity:1}]},
   {operationKey:op2,items:[{inventoryId:'a',quantity:1}]},
  ],unambiguous:true});
  expect(fullIssueBatches({lines:[...lines].reverse(),movements:[...movements].reverse()})).toEqual(fullIssueBatches({lines,movements}));
 });
 it('keeps equal handovers unresolved and rejects missing, surplus, duplicate or wrong ledger rows',()=>{
  const lines=[line('a',2),line('b',2)];
  const movements=[move('a',op1,1),move('b',op1,1),move('a',op2,1),move('b',op2,1)];
  expect(fullIssueBatches({lines,movements})?.unambiguous).toBe(false);
  for(const rows of [
   movements.slice(1),[...movements,move('a',op1,1)],
   [move('a',op1,2),move('b',op1,1),move('b',op1,1)],
   [{...move('a',op1,2),kind:'COURIER_SEND' as const},move('b',op1,2)],
   [move('a',op1,2),{...move('b',op1,2),reservedDelta:0}],
   [move('a','',2),move('b',op1,2)],
  ])expect(fullIssueBatches({lines,movements:rows})).toBeNull();
  expect(fullIssueBatches({lines:[line('a',2,1),line('b',2)],movements})).toBeNull();
 });
});
