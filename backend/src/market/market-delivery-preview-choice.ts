import {ConflictException} from '@nestjs/common';
import type {freezeDeliveryQuote} from './market-delivery-policy';

export type DeliveryPreviewChoice=ReturnType<typeof freezeDeliveryQuote>&{
 revision:string;goodsMinor:number;confirmedAt:string|null;source?:'CDEK_EDU';
};
export function readDeliveryPreviewChoice(value:unknown):DeliveryPreviewChoice|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const item=value as DeliveryPreviewChoice;
 return typeof item.revision==='string'&&typeof item.destination?.pointCode==='string'
  &&Number.isInteger(item.goodsMinor)&&(item.confirmedAt===null||typeof item.confirmedAt==='string')?item:null;
}
export function hasDeliveryPreviewConfirmation(value:unknown){
 return Boolean(readDeliveryPreviewChoice(value)?.confirmedAt);
}
export function requireNoDeliveryPreviewConfirmation(value:unknown){
 if(hasDeliveryPreviewConfirmation(value))throw new ConflictException('Сначала отмените выбор доставки в пункт выдачи.');
}
