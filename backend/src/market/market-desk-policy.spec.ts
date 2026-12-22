import {deskOrderScope,deskRoute} from './market-desk-policy';

describe('Market issue scopes',()=>{
 it('permits only pickup at the exact order point or the same configured synthetic stage',()=>{
  const row={warehouseId:'point',method:'PICKUP',eventId:null};
  expect(deskOrderScope('point',row,'synthetic-stage')).toEqual({warehouseId:'point',method:'PICKUP',eventRef:''});
  expect(deskOrderScope('other',row,'synthetic-stage')).toBeNull();
  expect(deskOrderScope('point',{...row,method:'COURIER'},'synthetic-stage')).toBeNull();
  expect(deskOrderScope('point',{...row,method:'PICKUP',eventId:'synthetic-stage'},'synthetic-stage')).toBeNull();
  expect(deskOrderScope('point',{...row,method:'EVENT',eventId:'synthetic-stage'},'synthetic-stage')).toEqual({warehouseId:'point',method:'EVENT',eventRef:'synthetic-stage'});
  expect(deskOrderScope('point',{...row,method:'EVENT',eventId:'other-event'},'synthetic-stage')).toBeNull();
  expect(deskOrderScope('point',{...row,method:'EVENT',eventId:'synthetic-stage'},null)).toBeNull();
 });
 it('only exempts exact desk eligibility/lookup/redemption routes from generic custom roles',()=>{
  expect(deskRoute('GET','/market/sandbox/desk')).toBe(true);
  expect(deskRoute('GET','/market/sandbox/desk/order-id')).toBe(true);
  expect(deskRoute('POST','/market/sandbox/desk/order-id')).toBe(true);
  expect(deskRoute('GET','/market/sandbox/desk/pickup-proof/context')).toBe(true);
  for(const endpoint of ['preview','issue','orders/order-01/ready']){
   expect(deskRoute('POST','/market/sandbox/desk/pickup-proof/'+endpoint)).toBe(true);
   expect(deskRoute('GET','/market/sandbox/desk/pickup-proof/'+endpoint)).toBe(false);
  }
  for(const [method,path] of [['POST','/market/sandbox/desk'],['PATCH','/market/sandbox/desk/order-id'],['GET','/market/admin/sandbox/desk/operator'],['GET','/market/sandbox/desk/order-id/detail']]){
   expect(deskRoute(method,path)).toBe(false);
  }
 });
});
