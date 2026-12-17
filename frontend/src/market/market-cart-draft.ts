import {cartSkuAvailable,emptyCart,marketCartAdd,marketVariantKey,receivingBasketParam,receivingOptionId,type Cart,type Product} from './market-model.ts';
import type {MarketReceivingOptions} from './market-delivery-preview';

const lifetime=48*60*60*1000;
const key=(value:unknown):value is string=>typeof value==='string'&&/^[a-z0-9_-]{1,128}$/i.test(value);
const money=(value:unknown):value is number=>Number.isSafeInteger(value)&&Number(value)>0&&Number(value)<=100_000_000;
const short=(value:unknown):value is string=>typeof value==='string'&&value.length<=100&&Boolean(value.trim())&&!/[\u0000-\u001f\u007f]/u.test(value);
const fields=(value:object,names:string[])=>Object.keys(value).every(name=>names.includes(name));
type Item={productId:string;skuId:string;quantity:number;priceMinor:number;color?:string;size?:string};
type Pickup={method:'PICKUP'|'EVENT';warehouseId:string;stageId?:string};
type Draft={expiresAt:number;items:Item[];pickup?:Pickup};
export const draftStorageKey=(buyerId:string)=>key(buyerId)?'usd:market:draft-v1:'+buyerId:null;
export const cartForBuyer=(cart:Cart,buyerId?:string)=>cart.savedFor&&cart.savedFor!==buyerId?emptyCart():cart;

function parse(input:unknown,now:number,expiresCheck=true):Draft|null{
 if(!input||typeof input!=='object')return null;
 const v=input as Draft,{expiresAt,items,pickup}=v;
 if(!fields(v,['expiresAt','items','pickup'])||!Number.isSafeInteger(expiresAt)||
  (expiresCheck&&(expiresAt<=now||expiresAt>now+lifetime))||!Array.isArray(items)||items.length<1||items.length>30)return null;
 if(!items.every(row=>row&&typeof row==='object'&&fields(row,['productId','skuId','quantity','priceMinor','color','size'])&&
  key(row.productId)&&key(row.skuId)&&money(row.priceMinor)&&
  ((row.color===undefined&&row.size===undefined)||(short(row.color)&&short(row.size))))||
  new Set(items.map(row=>row.skuId)).size!==items.length||!receivingBasketParam(items))return null;
 if(pickup!==undefined&&(!pickup||typeof pickup!=='object'||!fields(pickup,['method','warehouseId','stageId'])||
  !key(pickup.warehouseId)||(pickup.method!=='PICKUP'&&pickup.method!=='EVENT')||
  (pickup.method==='EVENT'?!key(pickup.stageId):pickup.stageId!==undefined)))return null;
 return v;
}

export function draftPayload(cart:Cart,now=Date.now(),expiresAt=now+lifetime):Draft|null{
 if(cart.requestKey)return null;
 const receiving=cart.receiving;
 const pickup=receiving&&(receiving.method==='PICKUP'||receiving.method==='EVENT')?
  {method:receiving.method,warehouseId:receiving.warehouseId,...(receiving.stageId?{stageId:receiving.stageId}:{})}:undefined;
 const items=cart.lines.map(({productId,skuId,quantity,priceMinor,color,size})=>({
  productId,skuId,quantity,priceMinor,...(color&&size?{color,size}:{}),
 }));
 return parse({expiresAt,items,...(pickup?{pickup}:{})},now,false);
}

export function parseCartDraft(raw:string|null,now=Date.now()):Draft|null{
 if(!raw||raw.length>24_000)return null;
 try{return parse(JSON.parse(raw),now)}catch{return null}
}

export class DraftUnavailable extends Error{}

export async function verifiedDraftCart(draft:Draft,product:(id:string)=>Promise<Product>,
 receiving:(basket:string)=>Promise<MarketReceivingOptions>,signal?:AbortSignal){
 let cart=emptyCart();
 const ids=[...new Set(draft.items.map(row=>row.productId))];
 const catalog=new Map<string,Product>();
 for(let i=0;i<ids.length;i+=4){
  signal?.throwIfAborted();
  const chunk=await Promise.all(ids.slice(i,i+4).map(async id=>{
   const item=await product(id).catch(error=>{
    if((error as {status?:number})?.status===404)throw new DraftUnavailable('Товар из сохранённой корзины больше недоступен. Выберите его заново в каталоге.');
    throw error;
   });
   if(item?.id!==id||!Array.isArray(item.variants))throw new DraftUnavailable('Товар из сохранённой корзины недоступен.');
   return item;
  }));
  for(const item of chunk)catalog.set(item.id,item);
 }
 for(const row of draft.items){
  const item=catalog.get(row.productId) as Product;
  const sku=item.variants.find(x=>x.id===row.skuId);
  if(!sku||(sku.color?.trim()||undefined)!==row.color||(sku.size?.trim()||undefined)!==row.size)
   throw new DraftUnavailable('Вариант товара изменился. Добавьте нужный вариант из каталога.');
  if(sku.priceMinor!==row.priceMinor)throw new DraftUnavailable('Цена товара изменилась. Посмотрите актуальную цену в каталоге.');
  if(cartSkuAvailable(sku)<row.quantity)throw new DraftUnavailable('Остаток изменился. Добавьте доступное количество из каталога.');
  const photo=row.color&&item.colorMedia?.find(value=>marketVariantKey(value.color)===marketVariantKey(row.color as string))?.photoAssetId;
  cart=marketCartAdd(cart,item,sku,row.quantity,photo||undefined);
 }
 signal?.throwIfAborted();
 const basket=receivingBasketParam(draft.items);
 if(!basket)throw new DraftUnavailable('Нужно собрать корзину заново.');
 const fresh=await receiving(basket);
 const options=(fresh?.options??[]).filter(row=>row&&key(row.warehouseId)&&typeof row.label==='string'&&Boolean(row.label.trim())&&
  ((row.method==='PICKUP'&&row.stageId===undefined)||(row.method==='EVENT'&&key(row.stageId))||
   (row.method==='COURIER'&&row.stageId===undefined)));
 // Current courier information is processed by the ordinary basket, never by a saved quote.
 if(!options.length)throw new DraftUnavailable('Сейчас эти товары нельзя получить вместе. Проверьте варианты в каталоге.');
 const saved=draft.pickup;
 const current=saved&&options.find(x=>x.method!=='COURIER'&&receivingOptionId(x)===receivingOptionId({...saved,label:''}));
 return {cart:current?{...cart,receiving:current}:cart,receivingChanged:Boolean(saved&&!current)};
}

export function readCartDraft(buyerId:string){
 const slot=draftStorageKey(buyerId);
 if(!slot)return null;
 try{
  const raw=window.localStorage.getItem(slot),draft=parseCartDraft(raw);
  if(raw&&draft)return {raw,draft};
  if(raw)window.localStorage.removeItem(slot);
 }catch{/* device storage can be disabled */}
 return null;
}

export function rememberCartDraft(buyerId:string,cart:Cart){
 const slot=draftStorageKey(buyerId),draft=draftPayload(cart);
 if(!slot||!draft)return null;
 const raw=JSON.stringify(draft);
 window.localStorage.setItem(slot,raw);
 return {raw,draft};
}

export function forgetCartDraft(buyerId:string,expected?:string){
 const slot=draftStorageKey(buyerId);
 if(!slot)return true;
 try{
  const previous=window.localStorage.getItem(slot);
  if(expected!==undefined&&previous!==expected)return false;
  window.localStorage.removeItem(slot);
  return window.localStorage.getItem(slot)===null;
 }catch{return false}
}

export function forgetDraftAfterEdit(cart:Cart){
 if(!cart.savedFor)return;
 const existing=readCartDraft(cart.savedFor);
 if(existing&&JSON.stringify(draftPayload(cart,Date.now(),existing.draft.expiresAt))===existing.raw)
  forgetCartDraft(cart.savedFor,existing.raw);
}
