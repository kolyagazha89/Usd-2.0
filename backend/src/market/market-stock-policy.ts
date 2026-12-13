import {BadRequestException,ConflictException} from '@nestjs/common';

export type BasketLine={skuId:string;quantity:number};
export type Inventory={onHand:number;reserved:number};
export type MarketOffer={id:string;sku:string;title:string;variant:string;priceMinor:number;currency:string;active:boolean};
export const marketCurrency='RUB' as const;
export const maxUnitPriceMinor=10_000_000;
const maxDistinct=30,maxQuantity=25,maxUnits=250,maxOnHand=1_000_000,maxBasketMinor=100_000_000;

function normalizedId(value:unknown){
 if(typeof value!=='string'||!/^[a-z0-9_-]{1,128}$/i.test(value))throw new BadRequestException('Проверьте выбранный вариант товара');
 return value;
}

export function normalizeMarketBasket(value:unknown):BasketLine[]{
 if(!Array.isArray(value)||!value.length||value.length>60)throw new BadRequestException('Добавьте товары в корзину');
 const grouped=new Map<string,number>();
 let total=0;
 for(const raw of value){
  if(typeof raw!=='object'||!raw||Array.isArray(raw))throw new BadRequestException('Проверьте корзину');
  const skuId=normalizedId(raw.skuId),quantity=raw.quantity;
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>maxQuantity)throw new BadRequestException('Количество товара должно быть целым и положительным');
  const combined=(grouped.get(skuId)??0)+quantity;
  if(combined>maxQuantity)throw new BadRequestException('Не больше '+maxQuantity+' единиц одного варианта в заказе');
  grouped.set(skuId,combined);total+=quantity;
 }
 if(grouped.size>maxDistinct||total>maxUnits)throw new BadRequestException('Слишком много товаров в заказе');
 return [...grouped].sort(([first],[second])=>first<second?-1:first>second?1:0).map(([skuId,quantity])=>({skuId,quantity}));
}

export function availableUnits({onHand,reserved}:Inventory){
 if(!Number.isSafeInteger(onHand)||onHand<0||onHand>maxOnHand||
    !Number.isSafeInteger(reserved)||reserved<0||reserved>onHand)throw new ConflictException('Остаток не согласован с резервом');
 return onHand-reserved;
}

export function inventoryAfterAdjustment(inventory:Inventory,delta:number){
 availableUnits(inventory);
 if(!Number.isSafeInteger(delta)||!delta||Math.abs(delta)>maxOnHand)throw new BadRequestException('Укажите ненулевое целое изменение остатка');
 const next={onHand:inventory.onHand+delta,reserved:inventory.reserved};
 if(next.onHand<next.reserved)throw new ConflictException('Нельзя снять складской остаток, уже занятый резервом');
 return {...next,available:availableUnits(next)};
}

export function orderPriceSnapshot(basket:BasketLine[],catalog:MarketOffer[]){
 const offers=new Map(catalog.map(offer=>[offer.id,offer]));
 let totalMinor=0;
 const lines=basket.map(({skuId,quantity})=>{
  const offer=offers.get(skuId);
  if(!offer?.active||offer.currency!==marketCurrency||!Number.isSafeInteger(offer.priceMinor)||offer.priceMinor<1||offer.priceMinor>maxUnitPriceMinor){
   throw new ConflictException('Один из вариантов больше недоступен. Обновите корзину.');
  }
  const subtotalMinor=offer.priceMinor*quantity;
  totalMinor+=subtotalMinor;
  if(totalMinor>maxBasketMinor)throw new BadRequestException('Сумма заказа превышает лимит');
  return {skuId,sku:offer.sku,title:offer.title,variant:offer.variant,priceMinor:offer.priceMinor,quantity,subtotalMinor};
 });
 if(!lines.length)throw new BadRequestException('Добавьте товары в корзину');
 return {currency:marketCurrency,totalMinor,lines};
}

export function reservationCloseState(state:string,expiresAt:Date,now:Date,reason:'CANCEL'|'TIMEOUT'){
 if(state!=='HELD')return null;
 if(expiresAt.getTime()<=now.getTime())return 'EXPIRED' as const;
 return reason==='CANCEL'?'CANCELLED' as const:null;
}
