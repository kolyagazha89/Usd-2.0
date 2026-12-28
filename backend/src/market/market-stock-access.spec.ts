import {commercialModePresent,customerStorefrontPaused} from './market-storefront-policy';
import {realStockEnabled,warehouseAdmin} from './market-stock-access';
import {jest} from '@jest/globals';
import {marketSandboxEnabled} from './market-sandbox-policy';
describe('real stock is independent of the public/sandbox shopper',()=>{
 it('never opens the buyer storefront during preparation, including mixed modes',()=>{
  const flags={USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_MARKET_PILOT_ENABLED:'true'};
  expect(customerStorefrontPaused({storefrontPaused:false},flags)).toBe(true);
  expect(customerStorefrontPaused({storefrontPaused:false},{...flags,USD_SYNTHETIC_CANDIDATE:'true'})).toBe(true);
  expect(customerStorefrontPaused({storefrontPaused:true},{})).toBe(true);
  expect(customerStorefrontPaused({storefrontPaused:false},{})).toBe(false);
 });
 it('never remounts old store for a real deployment with historical orders, even if sales/stock flags withdrawn',async()=>{
  const db={marketCommercialOrder:{findFirst:jest.fn<any>().mockResolvedValue(null)}};
  const env={NODE_ENV:'production'};
  expect(await commercialModePresent(db as any,env)).toBe(false);
  expect(db.marketCommercialOrder.findFirst).toHaveBeenCalledWith({select:{id:true}});
  db.marketCommercialOrder.findFirst.mockResolvedValueOnce({id:'ignored'});
  expect(await commercialModePresent(db as any,env)).toBe(true);
  db.marketCommercialOrder.findFirst.mockClear();
  expect(await commercialModePresent(db as any,{...env,USD_MARKET_ACCEPTED_CONTRACT:'previous-contract'})).toBe(true);
  expect(customerStorefrontPaused({storefrontPaused:false},{...env,USD_MARKET_ACCEPTED_CONTRACT:'previous-contract'})).toBe(true);
  expect(await commercialModePresent(db as any,{...env,USD_SYNTHETIC_CANDIDATE:'true'})).toBe(false);
  expect(db.marketCommercialOrder.findFirst).not.toHaveBeenCalled();
 });
 it('must explicitly opt in on an ordinary non-LAN host and fail closed on ambiguity',()=>{
  const flags={USD_MARKET_STOCK_OPERATIONS_ENABLED:'true'};
  expect(realStockEnabled({})).toBe(false);expect(realStockEnabled({...flags,USD_MARKET_PILOT_ENABLED:'false'})).toBe(true);
  for(const k of ['USD_SYNTHETIC_CANDIDATE','USD_VENUE_LAN_MODE','USD_MARKET_SANDBOX_CHECKOUT_ENABLED','USD_MARKET_SYNTHETIC_OFFLINE_ENABLED','USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED','USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED']){
   for(const v of ['true','yes','0'])expect(realStockEnabled({...flags,[k]:v})).toBe(false);
  }
  const fixture={USD_SYNTHETIC_CANDIDATE:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_MARKET_PILOT_ENABLED:'true'};
  expect(marketSandboxEnabled(fixture)).toBe(true);expect(realStockEnabled(fixture)).toBe(false);
  expect(marketSandboxEnabled({...flags,...fixture})).toBe(false);expect(realStockEnabled({...flags,...fixture})).toBe(false);
  expect(()=>warehouseAdmin({role:'ADMIN'},'unexpected' as 'stock')).toThrow();
 });
});
