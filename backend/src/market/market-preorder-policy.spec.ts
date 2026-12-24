import {canListPreorder,preorderQuantity,validatePreorderOffer} from './market-preorder-policy';
const now=new Date('2026-12-13T10:00:00.000Z');
const open={limit:12,closesOn:'2026-12-26',plannedOn:'2027-01-15',isActive:true};
describe('Market preorder interest',()=>{
 it('permits a bounded validation window but never guarantees fulfillment or same-day shipping',()=>{
  expect(validatePreorderOffer(open,now)).toEqual(open);
  for(const input of [{...open,limit:0},{...open,limit:251},{...open,closesOn:'2026-02-31'},
   {...open,closesOn:'2026-12-12'},{...open,plannedOn:'2026-12-24'},{...open,plannedOn:'2028-01-15'}]){
   expect(()=>validatePreorderOffer(input,now)).toThrow();
  }
 });
 it('separates preorder capacity from stock and refuses closed/unpublished or unavailable records',()=>{
  expect(canListPreorder({...open,claimed:11},true,now)).toBe(true);
  expect(canListPreorder({...open,claimed:12},true,now)).toBe(false);
  expect(canListPreorder({...open,claimed:1},false,now)).toBe(false);
  expect(canListPreorder({...open,claimed:1,isActive:false},true,now)).toBe(false);
  expect(preorderQuantity(3,10,12)).toBe(false);
  expect(preorderQuantity(2,10,12)).toBe(true);
  expect(preorderQuantity(6,0,12)).toBe(false);
 });
});
