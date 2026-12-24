import {BadRequestException,ConflictException} from '@nestjs/common';
import {availableUnits,inventoryAfterAdjustment,normalizeMarketBasket,orderPriceSnapshot,reservationCloseState} from './market-stock-policy';

test('normalizes duplicate SKUs before sorting the lock order',()=>{
 expect(normalizeMarketBasket([{skuId:'b',quantity:1},{skuId:'a',quantity:2},{skuId:'b',quantity:3}]))
  .toEqual([{skuId:'a',quantity:2},{skuId:'b',quantity:4}]);
 expect(()=>normalizeMarketBasket([{skuId:'a',quantity:20},{skuId:'a',quantity:6}])).toThrow(BadRequestException);
 expect(()=>normalizeMarketBasket([{skuId:'a',quantity:0.5}])).toThrow(BadRequestException);
 expect(()=>normalizeMarketBasket([{skuId:'a',quantity:'2'}])).toThrow(BadRequestException);
});

test('sellable units exclude live reservations',()=>{
 expect(availableUnits({onHand:8,reserved:3})).toBe(5);
 expect(()=>availableUnits({onHand:2,reserved:3})).toThrow(ConflictException);
 expect(inventoryAfterAdjustment({onHand:8,reserved:3},-5)).toEqual({onHand:3,reserved:3,available:0});
 expect(()=>inventoryAfterAdjustment({onHand:8,reserved:3},-6)).toThrow(ConflictException);
 expect(()=>inventoryAfterAdjustment({onHand:8,reserved:3},0)).toThrow(BadRequestException);
});

test('freezes SKU, variant, name and money server-side, never cart client prices',()=>{
 const rows=normalizeMarketBasket([{skuId:'shirt-m',quantity:2,priceMinor:1}]);
 const catalog=[{id:'shirt-m',sku:'SHIRT-M',title:'Футболка USD',variant:'Чёрная · M',priceMinor:170000,currency:'RUB',active:true}];
 const order=orderPriceSnapshot(rows,catalog);
 expect(order).toEqual({currency:'RUB',totalMinor:340000,lines:[
  {skuId:'shirt-m',sku:'SHIRT-M',title:'Футболка USD',variant:'Чёрная · M',priceMinor:170000,quantity:2,subtotalMinor:340000},
 ]});
 catalog[0].priceMinor=190000;
 expect(order.lines[0].priceMinor).toBe(170000);
 expect(()=>orderPriceSnapshot(rows,[{...catalog[0],active:false}])).toThrow(ConflictException);
 expect(()=>orderPriceSnapshot(rows,[{...catalog[0],currency:'USD'}])).toThrow(ConflictException);
});

test('a reservation only closes once, with expiry winning at the boundary, and never creates a paid status',()=>{
 const expiry=new Date('2026-12-13T21:00Z'),before=new Date('2026-12-13T20:59Z');
 expect(reservationCloseState('HELD',expiry,before,'CANCEL')).toBe('CANCELLED');
 expect(reservationCloseState('HELD',expiry,expiry,'CANCEL')).toBe('EXPIRED');
 expect(reservationCloseState('HELD',expiry,before,'TIMEOUT')).toBeNull();
 expect(reservationCloseState('HELD',expiry,expiry,'TIMEOUT')).toBe('EXPIRED');
 expect(reservationCloseState('EXPIRED',expiry,expiry,'CANCEL')).toBeNull();
 expect(reservationCloseState('CANCELLED',expiry,expiry,'TIMEOUT')).toBeNull();
});
