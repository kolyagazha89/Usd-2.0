import {apiGet,apiPostOnce} from '../api';
import {cartSkuAvailable,emptyCart,marketSkuLabel,marketVariantKey,type Cart,type CartLine,type Product} from './market-model';
import {commercialItems,orderTotal,type LocalReceivingOption} from './market-commercial-checkout-client';

const prefix='usd:market:commercial-cart-v1:';
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\p{Cc}\p{Cf}]/u.test(v);
const number=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const slot=(buyer?:string)=>`${prefix}${buyer&&id(buyer)?'buyer:'+buyer:'guest'}`;
function parse(raw:unknown,buyer?:string):Cart|null{
 if(!object(raw)||!Array.isArray(raw.lines)||raw.lines.length>30||raw.requestKey!==null||raw.point!==null||raw.receiving!==undefined||raw.savedFor!==buyer)return null;
 const seen=new Set<string>(),lines:CartLine[]=[];
 for(const row of raw.lines){
  if(!object(row)||!id(row.skuId)||seen.has(row.skuId)||!id(row.productId)||!text(row.title,120)||!text(row.variant,200)||!number(row.priceMinor,1,10_000_000)||!number(row.quantity,1,25)||!number(row.available,0,1_000_000)||!(row.color===undefined&&row.size===undefined||text(row.color,54)&&text(row.size,32)))return null;
  seen.add(row.skuId);lines.push({productId:row.productId,skuId:row.skuId,title:row.title,variant:row.variant,priceMinor:row.priceMinor,quantity:row.quantity,available:row.available,...(typeof row.color==='string'&&typeof row.size==='string'?{color:row.color,size:row.size}:{}),...(id(row.coverAssetId)?{coverAssetId:row.coverAssetId}:{}),...(id(row.fallbackCoverAssetId)?{fallbackCoverAssetId:row.fallbackCoverAssetId}:{})});
 }
 if(lines.reduce((sum,row)=>sum+row.quantity,0)>250||orderTotal(lines)>100_000_000)return null;
 return {...emptyCart(),lines,...(buyer?{savedFor:buyer}:{})};
}
function readSlot(buyer?:string){try{return parse(JSON.parse(sessionStorage.getItem(slot(buyer))??'null'),buyer);}catch{return null;}}
export function readCommercialCart(buyer?:string){
 const owned=buyer?readSlot(buyer):null;
 if(owned)return {cart:owned,borrowedGuest:false,otherGuest:Boolean(readSlot()?.lines.length)};
 const guest=readSlot();
 return {cart:guest?.lines.length?{...guest,...(buyer?{savedFor:buyer}:{})}:({...emptyCart(),...(buyer?{savedFor:buyer}:{})}),borrowedGuest:Boolean(buyer&&guest?.lines.length),otherGuest:false};
}
export function writeCommercialCart(buyer:string|undefined,cart:Cart){
 const next=parse({...emptyCart(),lines:cart.lines,...(buyer?{savedFor:buyer}:{})},buyer);
 if(!next)return false;
 try{if(buyer||next.lines.length)sessionStorage.setItem(slot(buyer),JSON.stringify(next));else sessionStorage.removeItem(slot(buyer));return true;}catch{return false;}
}
export function adoptCommercialGuest(buyer:string,cart:Cart){
 if(!writeCommercialCart(buyer,cart))return false;
 try{sessionStorage.removeItem(slot());return true;}catch{return false;}
}
export function guestCommercialCart(){return readSlot()??emptyCart();}
export function clearCommercialGuest(){try{sessionStorage.removeItem(slot());return true;}catch{return false;}}
export type CommercialReceiving={localOptions:LocalReceivingOption[];deliveryWarehouses:{warehouseId:string;label:string}[]};
export async function commercialReceiving(lines:readonly CartLine[]):Promise<CommercialReceiving>{
 const raw=await apiPostOnce<unknown>('/market/commercial/receiving-options',{items:commercialItems(lines),quotedGoodsMinor:orderTotal(lines)});
 if(!object(raw)||!Array.isArray(raw.localOptions)||raw.localOptions.length>250||!Array.isArray(raw.deliveryWarehouses)||raw.deliveryWarehouses.length>250)throw new Error('Не удалось проверить способы получения.');
 const localOptions:LocalReceivingOption[]=[],deliveryWarehouses:CommercialReceiving['deliveryWarehouses']=[],seen=new Set<string>();
 for(const row of raw.localOptions){
  if(!object(row)||!id(row.warehouseId)||!text(row.label,500)||row.method!=='EVENT'&&row.method!=='PICKUP'||row.method==='EVENT'&&!id(row.stageId)||row.method==='PICKUP'&&row.stageId!==undefined)throw new Error('Не удалось проверить способы получения.');
  const key=[row.method,row.warehouseId,row.stageId??''].join(':');if(seen.has(key))throw new Error('Неоднозначный способ получения.');seen.add(key);
  localOptions.push({method:row.method,warehouseId:row.warehouseId,label:row.label,...(typeof row.stageId==='string'?{stageId:row.stageId}:{})});
 }
 for(const row of raw.deliveryWarehouses){if(!object(row)||!id(row.warehouseId)||!text(row.label,120)||deliveryWarehouses.some(r=>r.warehouseId===row.warehouseId))throw new Error('Не удалось проверить склады отправки.');deliveryWarehouses.push({warehouseId:row.warehouseId,label:row.label});}
 return {localOptions,deliveryWarehouses};
}
/** An explicit refresh updates price/stock, never changes selected quantity or SKU identity. */
export async function refreshCommercialLines(lines:readonly CartLine[]){
 const byId=new Map<string,Product>();const products=[...new Set(lines.map(l=>l.productId))];
 for(let i=0;i<products.length;i+=4){const chunk=await Promise.all(products.slice(i,i+4).map(async productId=>{
  if(!id(productId))throw new Error('Удалите недоступный товар и выберите его заново.');
  const raw=await apiGet<Product>('/market/commercial/catalog/'+encodeURIComponent(productId));
  if(!raw||raw.id!==productId||!Array.isArray(raw.variants))throw new Error('Товар больше недоступен.');return raw;
 }));for(const product of chunk)byId.set(product.id,product);}
 return lines.map(line=>{
  const product=byId.get(line.productId??''),sku=product?.variants.find(s=>s.id===line.skuId);
  if(!product||!sku||(sku.color?.trim()||undefined)!==line.color||(sku.size?.trim()||undefined)!==line.size)throw new Error('Вариант или товар изменился. Уберите его из корзины и добавьте заново.');
  const media=line.color?product.colorMedia?.find(m=>marketVariantKey(m.color)===marketVariantKey(line.color!))?.photoAssetId:undefined;
  return {...line,title:product.title,variant:marketSkuLabel(sku),priceMinor:sku.priceMinor,available:cartSkuAvailable(sku),coverAssetId:media??product.coverAssetId??null,fallbackCoverAssetId:media?product.coverAssetId??null:null};
 });
}
