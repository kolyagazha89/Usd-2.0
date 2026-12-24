import {ForbiddenException,NotFoundException} from '@nestjs/common';
import {marketSandboxEnabled} from './market-sandbox-policy';

export type WarehouseMode='sandbox'|'stock';
type Env=Record<string,string|undefined>;
const off=(v:string|undefined)=>v===undefined||v===''||v==='false';
// This gate must never depend on public storefront settings or synthetic checkouts.
export function realStockEnabled(env:Env=process.env){
 return env.USD_MARKET_STOCK_OPERATIONS_ENABLED==='true'&&
  ['USD_VENUE_LAN_MODE','USD_SYNTHETIC_CANDIDATE','USD_MARKET_SANDBOX_CHECKOUT_ENABLED','USD_MARKET_SYNTHETIC_OFFLINE_ENABLED','USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED','USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED']
   .every(name=>off(env[name]));
}
export function warehouseAdmin(actor:{role:string},mode:WarehouseMode='sandbox'){
 const enabled=mode==='stock'?realStockEnabled():mode==='sandbox'&&marketSandboxEnabled();
 if(!enabled)throw new NotFoundException('Складской режим недоступен.');
 if(actor.role!=='ADMIN')throw new ForbiddenException();
}
