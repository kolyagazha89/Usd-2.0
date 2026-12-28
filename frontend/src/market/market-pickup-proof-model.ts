export type PickupProof={proof:string;expiresAt:string;simulation:true};
export type PickupContext={stageId:string;stageName:string;warehouseId:string;warehouseName:string};
export type PickupLine={id:string;title:string;variant:string;quantity:number;issuedQuantity:number};
export type PickupOrder={id:string;location:string;method:'EVENT';items:PickupLine[]};
export type PickupPreview={orders:PickupOrder[];expiresAt:string;simulation:true};
const token=/^[A-Za-z0-9_-]{43}$/;
const pickupPrefix='USD-MARKET-PICKUP:';
const sportsId=/^\/usd-id\/[a-f0-9]{48}$/;
export function readMarketPickupProof(raw:string,origin:string):string|null{
 if(raw.length>256)return null;
 if(raw.startsWith(pickupPrefix)){
  const value=raw.slice(pickupPrefix.length);
  return token.test(value)?value:null;
 }
 try{
  const url=new URL(raw);
  if(url.origin!==origin||url.username||url.password||url.search||!sportsId.test(url.pathname))return null;
  const match=/^#market-pickup=([A-Za-z0-9_-]{43})$/.exec(url.hash);
  return match?.[1]??null;
 }catch{return null}
}
export function makeMarketPickupQr(value:string,sportsUrl=''):string|null{
 if(!token.test(value))return null;
 return sportsUrl?sportsUrl+'#market-pickup='+value:pickupPrefix+value;
}
export function marketPickupExpires(expiresAt:string,now=Date.now()):number{
 const remaining=Date.parse(expiresAt)-now;
 return Number.isFinite(remaining)?Math.min(120_000,Math.max(0,remaining)):0;
}
export function checkedPickupLines(order:PickupOrder|null,counts:Record<string,number>){
 return order?.items.flatMap(line=>{
  const quantity=counts[line.id];
  return Number.isInteger(quantity)&&quantity>0&&quantity<=line.quantity-line.issuedQuantity?[{lineId:line.id,quantity}]:[];
 })??[];
}
export function responseStatus(error:unknown):number|undefined{
 return error!==null&&typeof error==='object'&&'status' in error&&typeof error.status==='number'?error.status:undefined;
}

/** A cooldown is not a failed connection. Only the server can confirm the same live proof.
 * Do not preserve a previous tab's, account's or pickup point's code on a generic 429. */
export function pickupRemintCooldown(error:unknown):{retryMs:number;activeExpiresAt:string|null}|null{
 if(responseStatus(error)!==429)return null;
 const body=error&&typeof error==='object'&&'responseBody' in error?error.responseBody:null;
 if(!body||typeof body!=='object'||!('code' in body)||body.code!=='MARKET_PICKUP_REMINT_COOLDOWN'){
  return {retryMs:5_000,activeExpiresAt:null};
 }
 const retry='retryAfterMs' in body?body.retryAfterMs:null;
 return {retryMs:typeof retry==='number'&&Number.isFinite(retry)?Math.min(5_000,Math.max(1,retry)):5_000,
  activeExpiresAt:'activeExpiresAt' in body&&typeof body.activeExpiresAt==='string'?body.activeExpiresAt:null};
}

// Commercial and simulation proofs are deliberately distinguishable. An old/paper
// sports URL can still open the registration, but can never authorize a handover.
const commercialPrefix='USD-MARKET-LIVE-PICKUP:';
export type CommercialPickupCode={proof:string;sportsToken?:string};
export function readCommercialPickupQr(raw:string,origin:string):CommercialPickupCode|null{
 const value=raw.trim();
 if(value.length>256)return null;
 if(value.startsWith(commercialPrefix)){
  const proof=value.slice(commercialPrefix.length);
  return token.test(proof)?{proof}:null;
 }
 try{
  const url=new URL(value);
  if(url.origin!==origin||url.username||url.password||url.search||!sportsId.test(url.pathname))return null;
  const match=/^#market-live-pickup=([A-Za-z0-9_-]{43})$/.exec(url.hash);
  return match?{proof:match[1],sportsToken:url.pathname.slice('/usd-id/'.length)}:null;
 }catch{return null}
}
export function makeCommercialPickupQr(value:string,sportsUrl=''):string|null{
 if(!token.test(value))return null;
 return sportsUrl?sportsUrl+'#market-live-pickup='+value:commercialPrefix+value;
}
