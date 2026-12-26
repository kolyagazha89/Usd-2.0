export const marketCategories={CLOTHING:'Одежда',ACCESSORIES:'Аксессуары',COLLECTIONS:'Коллекции',SETS:'Комплекты'} as const;
export type MarketCategory=keyof typeof marketCategories;
export type Point={id:string;name:string;pickupNote:string};
export type Sku={id:string;code:string;variant:string;color?:string|null;size?:string|null;priceMinor:number;points:{id:string;available:number}[]};
export type MarketColorMedia={color:string;swatchHex:string|null;photoAssetId:string|null;dormant?:true};
export const marketSwatchHex=(value:unknown):value is string=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value);
export type Product={id:string;title:string;description:string;category:MarketCategory;coverAssetId?:string|null;thumbnailAssetId?:string|null;colorMedia?:MarketColorMedia[];variants:Sku[]};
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
export function availableCatalogVariants(variants:Sku[],{point,inStock}:Pick<CatalogFilters,'point'|'inStock'>){
 return point||inStock?variants.filter(sku=>sku.points.some(place=>place.available>0&&(!point||place.id===point))):variants;
}
export type CartLine={productId?:string;skuId:string;title:string;variant:string;color?:string;size?:string;priceMinor:number;quantity:number;available:number;coverAssetId?:string|null;fallbackCoverAssetId?:string|null};
export type ReceivingMethod='PICKUP'|'EVENT'|'COURIER';
export type DeliveryQuote={destination:string;label:string;feeMinor:number;totalMinor:number};
export type ReceivingOption={warehouseId:string;method:ReceivingMethod;stageId?:string;label:string;delivery?:DeliveryQuote};
export type Cart={point:Point|null;lines:CartLine[];requestKey:string|null;requestOwner?:string;receiving?:ReceivingOption;savedFor?:string;draftExpiresAt?:number};
export type ReceivingLine={skuId:string;quantity:number};
export function receivingBasketParam(lines:ReceivingLine[]){
 if(!lines.length||lines.length>30||lines.some(line=>!Number.isSafeInteger(line.quantity)||line.quantity<1||line.quantity>25)||
  lines.reduce((sum,line)=>sum+line.quantity,0)>250)return null;
 return lines.map(line=>line.skuId+':'+line.quantity).join(',');
}
export function cartWithReceivingLine(cart:Cart,skuId:string,quantity:number):ReceivingLine[]{
 const lines=cart.lines.map(({skuId,quantity})=>({skuId,quantity}));
 const current=lines.find(line=>line.skuId===skuId);
 return current?lines.map(line=>line.skuId===skuId?{skuId,quantity:line.quantity+quantity}:line):[...lines,{skuId,quantity}];
}
export const receivingOptionId=(option:ReceivingOption)=>[option.method,option.warehouseId,option.stageId??'',option.delivery?.destination??''].join(':');
export const marketMethod={PICKUP:'Самовывоз',EVENT:'Получение на этапе',COURIER:'Тестовая доставка'} as const;
export type MarketTestPayment={method:keyof typeof marketMethod;locationLabel:string;goodsMinor:number;feeMinor:number;totalMinor:number;currency:'RUB';approvedAt:string};
export type Order={id:string;providerAttemptExists?:boolean;state:'HELD'|'CANCELLED'|'EXPIRED'|'TEST_PAID';totalMinor:number;currency:'RUB';payment:'TEST_DISABLED'|'SIMULATED';
 paidCancellation?:{totalMinor:number;createdAt:string}|null;testPayment?:MarketTestPayment|null;receivingMethod?:ReceivingMethod|null;receivingStageId?:string|null;receivingNeedsReview?:true;warehouse:Point;createdAt:string;expiresAt:string;closedAt:string|null;issuedAt?:string|null;deliveredAt?:string|null;lines:{id:string;skuCode:string;title:string;variant:string;
 priceMinor:number;quantity:number;issuedQuantity?:number;subtotalMinor:number}[]};
export type Orders={enabled:boolean;items:Order[];hasMore:boolean};
const cartKey='usd:market:pilot-cart-v1';
export const emptyCart=():Cart=>({point:null,lines:[],requestKey:null});
export function readCart():Cart{
 try{
  const cart=JSON.parse(sessionStorage.getItem(cartKey)??'null') as Cart|null;
  if(cart&&Array.isArray(cart.lines)&&cart.lines.length<=30&&cart.lines.every(item=>typeof item.skuId==='string'&&
   Number.isSafeInteger(item.priceMinor)&&Number.isSafeInteger(item.quantity)&&item.quantity>=1&&item.quantity<=25)&&
   (!cart.point||typeof cart.point.id==='string'))return cart;
 }catch{/* session storage can be disabled */}
 return emptyCart();
}
export function writeCart(cart:Cart){try{sessionStorage.setItem(cartKey,JSON.stringify(cart))}catch{/* local state still works until reload */}}
const rubles=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',minimumFractionDigits:0,maximumFractionDigits:2});
export const price=(minor:number)=>rubles.format(minor/100);
export const orderState={HELD:'В тестовом резерве',CANCELLED:'Отменён',EXPIRED:'Резерв истёк',TEST_PAID:'Тестовая оплата прошла'} as const;
export const marketTime=(date:string)=>new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'}).format(new Date(date));
export function cartSkuAvailable(sku:Sku,pointId=''){
 return Math.max(0,...sku.points.filter(point=>!pointId||point.id===pointId).map(point=>point.available));
}
export const marketVariantKey=(label:string)=>label.normalize('NFKC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru');
export const marketSkuLabel=(sku:Pick<Sku,'variant'|'color'|'size'>)=>
 sku.color?.trim()&&sku.size?.trim()?`${sku.color.trim()} · ${sku.size.trim()}`:sku.variant;
// The API is ordered by price and UUID, not by garment size. Keep the SKU maps intact.
const sizeCollator=new Intl.Collator('ru',{numeric:true});
function apparelRank(key:string){
 const letter=/^(x*)(s|m|l)$/.exec(key);
 if(letter){
  if(letter[2]==='m')return letter[1]?100:0;
  return (letter[2]==='s'?-1:1)*(letter[1].length+1);
 }
 const numbered=/^([1-9]\d?)x(s|l)$/.exec(key);
 return numbered?(numbered[2]==='s'?-1:1)*(Number(numbered[1])+1):100;
}
export function compareMarketSizes(a:string,b:string){
 const left=marketVariantKey(a),right=marketVariantKey(b);
 return apparelRank(left)-apparelRank(right)||sizeCollator.compare(left,right);
}
export function marketVariantMatrix(skus:Sku[]){
 const colors=new Map<string,string>(),sizes=new Map<string,string>(),rows=new Map<string,Map<string,Sku>>();
 for(const sku of skus){
  const color=sku.color?.trim(),size=sku.size?.trim();
  if(!color||!size)return null;
  const c=marketVariantKey(color),sz=marketVariantKey(size),pairs=rows.get(c)??new Map<string,Sku>();
  if(pairs.has(sz))return null;
  if(!colors.has(c))colors.set(c,color);
  if(!sizes.has(sz))sizes.set(sz,size);
  pairs.set(sz,sku);rows.set(c,pairs);
 }
 if(!rows.size)return null;
 const orderedSizes=new Map([...sizes].sort(([a],[b])=>compareMarketSizes(a,b)));
 return {colors,sizes:orderedSizes,rows};
}
export function marketCartAdd(cart:Cart,product:Product,sku:Sku,quantity:number,colorPhoto?:string):Cart{
 if(cart.requestKey)throw new Error('В корзине есть неподтверждённый резерв. Сначала проверьте его статус.');
 const available=cartSkuAvailable(sku);
 const previous=cart.lines.find(line=>line.skuId===sku.id);
 const attrs=sku.color?.trim()&&sku.size?.trim()?{color:sku.color.trim(),size:sku.size.trim()}:{};
 if(previous&&(previous.color!==attrs.color||previous.size!==attrs.size))throw new Error('Вариант изменился. Удалите его из корзины и добавьте заново.');
 const nextQuantity=(previous?.quantity??0)+quantity;
 if(!Number.isSafeInteger(quantity)||quantity<1||nextQuantity>available||nextQuantity>25)throw new Error('Столько единиц этого варианта нет в наличии.');
 if(!receivingBasketParam(cartWithReceivingLine(cart,sku.id,quantity)))throw new Error('В корзине достигнут предел количества товаров.');
 const coverAssetId=colorPhoto??product.coverAssetId;
 const fallbackCoverAssetId=colorPhoto&&product.coverAssetId!==colorPhoto?product.coverAssetId:null;
 const row:CartLine={productId:product.id,skuId:sku.id,title:product.title,variant:marketSkuLabel(sku),...attrs,priceMinor:sku.priceMinor,quantity:nextQuantity,available,
  ...(coverAssetId?{coverAssetId}:{}),...(fallbackCoverAssetId?{fallbackCoverAssetId}:{})};
 // Adding a product never selects or changes receiving. Existing explicit
 // choices are checked against the entire updated basket by the checkout.
 return {...cart,lines:previous?cart.lines.map(line=>line.skuId===sku.id?row:line):[...cart.lines,row]};
}
