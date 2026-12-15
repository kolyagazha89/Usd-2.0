export const marketCategories={CLOTHING:'Одежда',ACCESSORIES:'Аксессуары',COLLECTIONS:'Коллекции',SETS:'Комплекты'} as const;
export type MarketCategory=keyof typeof marketCategories;
export type Point={id:string;name:string;pickupNote:string};
export type Sku={id:string;code:string;variant:string;priceMinor:number;points:{id:string;available:number}[]};
export type Product={id:string;title:string;description:string;category:MarketCategory;coverAssetId?:string|null;variants:Sku[]};
export type Catalog={enabled:boolean;items:Product[];hasMore:boolean};
type CatalogFilters={q:string;category:MarketCategory|'';point:string;inStock:boolean;page:number};
export function catalogFilters(path:string):CatalogFilters{
 const params=new URLSearchParams(path.split('?')[1]??''),category=params.get('category')??'';
 const rawPoint=params.get('point')??'',rawPage=params.get('page')??'';
 const point=/^[a-z0-9_-]{1,128}$/i.test(rawPoint)?rawPoint:'';
 return {q:(params.get('q')??'').trim().slice(0,100),category:Object.hasOwn(marketCategories,category)?category as MarketCategory:'',
  point,inStock:!point&&params.get('inStock')==='1',page:/^(0|[1-9]\d?)$/.test(rawPage)?Number(rawPage):0};
}
export function catalogParams({q,category,point,inStock,page}:CatalogFilters){
 return {q:q||null,category:category||null,point:point||null,inStock:!point&&inStock?'1':null,page:page?String(page):null};
}
export function emptyCatalogKind({q,category,point,inStock,page}:CatalogFilters,pointMissing:boolean){
 if(point&&pointMissing)return 'POINT_REMOVED';
 if(q||category||point||inStock)return 'FILTERS';
 return page>0?'PAGE':'CATALOG';
}
export function availableCatalogVariants(variants:Sku[],{point,inStock}:Pick<CatalogFilters,'point'|'inStock'>){
 return point||inStock?variants.filter(sku=>sku.points.some(place=>place.available>0&&(!point||place.id===point))):variants;
}
export type CartLine={skuId:string;title:string;variant:string;priceMinor:number;quantity:number;available:number};
export type MarketFulfillment=
 |{method:'PICKUP'|'DELIVERY'}
 |{method:'EVENT';eventId:string;label:string};
export type MarketFulfillmentOptions={delivery:boolean;events:MarketEventOption[]};
export type MarketEventOption={stageId:string;warehouseId:string;name:string;city:string;date:string};
export const fulfillmentLabel={PICKUP:'Самовывоз',DELIVERY:'Доставка',EVENT:'Получить на этапе'} as const;
export type Cart={point:Point|null;lines:CartLine[];requestKey:string|null;fulfillment?:MarketFulfillment};
export function resolveMarketFulfillment(method:MarketFulfillment['method'],eventId:string,options:MarketFulfillmentOptions|undefined,places:Point[],sku:Sku,preferredPoint:string){
 const availableAt=(id:string)=>sku.points.find(place=>place.id===id)?.available??0;
 const event=options?.events.find(row=>row.stageId===eventId);
 const point=method==='EVENT'?places.find(place=>place.id===event?.warehouseId):
  method==='DELIVERY'&&!options?.delivery?undefined:
  places.find(place=>place.id===preferredPoint&&availableAt(place.id)>0)??places.find(place=>availableAt(place.id)>0)??
  places.find(place=>place.id===preferredPoint)??places[0];
 return {point:point??null,available:point?availableAt(point.id):0};
}
function validFulfillment(raw:unknown):raw is MarketFulfillment{
 if(!raw||typeof raw!=='object'||!('method' in raw))return false;
 return raw.method==='PICKUP'||raw.method==='DELIVERY'||(raw.method==='EVENT'&&
  'eventId' in raw&&typeof raw.eventId==='string'&&/^[a-z0-9_-]{1,128}$/i.test(raw.eventId)&&
  'label' in raw&&typeof raw.label==='string'&&raw.label.length<=400);
}
const orderIntentKey='usd:market:order-intents-v1';
function orderIntents():[string,MarketFulfillment][]{
 try{
  const rows:unknown=JSON.parse(sessionStorage.getItem(orderIntentKey)??'[]');
  if(Array.isArray(rows))return rows.slice(-20).filter(row=>Array.isArray(row)&&typeof row[0]==='string'&&validFulfillment(row[1]));
 }catch{/* never block an order on local preferences */}
 return [];
}
export function readMarketOrderIntent(orderId:string){return orderIntents().find(([id])=>id===orderId)?.[1]}
export function writeMarketOrderIntent(orderId:string,value?:MarketFulfillment){
 try{
  const next=orderIntents().filter(([id])=>id!==orderId);
  if(value)next.push([orderId,value]);
  sessionStorage.setItem(orderIntentKey,JSON.stringify(next.slice(-20)));
 }catch{/* reservation is already stored on the server */}
}
export const marketMethod={PICKUP:'Самовывоз',EVENT:'Получение на этапе',COURIER:'Тестовая доставка'} as const;
export type MarketTestPayment={method:keyof typeof marketMethod;locationLabel:string;goodsMinor:number;feeMinor:number;totalMinor:number;currency:'RUB';approvedAt:string};
export type Order={id:string;state:'HELD'|'CANCELLED'|'EXPIRED'|'TEST_PAID'|'PAID';totalMinor:number;currency:'RUB';payment:'TEST_DISABLED'|'SIMULATED';
 testPayment?:MarketTestPayment|null;warehouse:Point;createdAt:string;expiresAt:string;closedAt:string|null;issuedAt?:string|null;deliveredAt?:string|null;lines:{id:string;skuCode:string;title:string;variant:string;
 priceMinor:number;quantity:number;issuedQuantity?:number;subtotalMinor:number}[]};
export type Orders={enabled:boolean;items:Order[];hasMore:boolean};
const cartKey='usd:market:pilot-cart-v1';
export const emptyCart=():Cart=>({point:null,lines:[],requestKey:null});
export function readCart():Cart{
 try{
  const cart=JSON.parse(sessionStorage.getItem(cartKey)??'null') as Cart|null;
  if(cart&&Array.isArray(cart.lines)&&cart.lines.length<=30&&cart.lines.every(item=>typeof item.skuId==='string'&&
   Number.isSafeInteger(item.priceMinor)&&Number.isSafeInteger(item.quantity)&&item.quantity>=1&&item.quantity<=25)&&
   (!cart.point||typeof cart.point.id==='string'))return {...cart,fulfillment:validFulfillment(cart.fulfillment)?cart.fulfillment:undefined};
 }catch{/* session storage can be disabled */}
 return emptyCart();
}
export function writeCart(cart:Cart){try{sessionStorage.setItem(cartKey,JSON.stringify(cart))}catch{/* local state still works until reload */}}
const rubles=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',minimumFractionDigits:0,maximumFractionDigits:2});
export const price=(minor:number)=>rubles.format(minor/100);
export const orderState={HELD:'В тестовом резерве',CANCELLED:'Отменён',EXPIRED:'Резерв истёк',TEST_PAID:'Тестовая оплата прошла',PAID:'Оплата подтверждена на стенде'} as const;
export const marketTime=(date:string)=>new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'}).format(new Date(date));
export function marketCartAdd(cart:Cart,product:Product,sku:Sku,point:Point,quantity:number,fulfillment:MarketFulfillment={method:'PICKUP'}):Cart{
 const previousChoice=cart.fulfillment??{method:'PICKUP'};
 if(cart.lines.length&&(previousChoice.method!==fulfillment.method
  ||(previousChoice.method==='EVENT'&&fulfillment.method==='EVENT'&&previousChoice.eventId!==fulfillment.eventId)))
  throw new Error('В корзине уже выбран другой способ или этап получения. Завершите этот заказ или очистите корзину.');
 if(cart.point&&cart.point.id!==point.id&&cart.lines.length)throw new Error('В текущей корзине другая точка получения. Сначала завершите заказ или очистите корзину.');
 const available=sku.points.find(place=>place.id===point.id)?.available??0;
 const previous=cart.lines.find(line=>line.skuId===sku.id);
 const nextQuantity=(previous?.quantity??0)+quantity;
 if(!Number.isSafeInteger(quantity)||quantity<1||nextQuantity>available||nextQuantity>25)throw new Error('Столько единиц нет в выбранной точке.');
 if(!previous&&cart.lines.length===30)throw new Error('В одном заказе не больше 30 вариантов.');
 const row:CartLine={skuId:sku.id,title:product.title,variant:sku.variant,priceMinor:sku.priceMinor,quantity:nextQuantity,available};
 return {point,fulfillment,lines:previous?cart.lines.map(line=>line.skuId===sku.id?row:line):[...cart.lines,row],requestKey:null};
}
