import {BadRequestException} from '@nestjs/common';

export type PreorderTerms={limit:number;closesOn:string;plannedOn:string;isActive:boolean};
export const preorderToday=(now:Date)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
function date(value:unknown){
 if(typeof value!=='string'||!/^20\d\d-\d\d-\d\d$/.test(value))throw new BadRequestException('Укажите даты предзаказа.');
 const stamp=new Date(value+'T00:00:00Z');
 if(!Number.isFinite(stamp.getTime())||stamp.toISOString().slice(0,10)!==value)throw new BadRequestException('Укажите существующие даты предзаказа.');
 return stamp.getTime();
}
export function validatePreorderOffer(terms:PreorderTerms,now=new Date()){
 const {limit,closesOn,plannedOn,isActive}=terms;
 const close=date(closesOn),due=date(plannedOn),today=date(preorderToday(now));
 if(!Number.isSafeInteger(limit)||limit<1||limit>250)throw new BadRequestException('Лимит предзаказа: от 1 до 250 единиц.');
 if(close<today||due<close||due-today>180*86_400_000){
  throw new BadRequestException('Дата сбора должна быть не раньше сегодня, ожидаемая дата не раньше окончания и не дальше полугода.');
 }
 return {limit,closesOn,plannedOn,isActive};
}
export function preorderQuantity(quantity:number,used:number,limit:number){
 return [quantity,used,limit].every(Number.isSafeInteger)&&quantity>0&&quantity<=5&&used>=0&&limit<=250&&used+quantity<=limit;
}
export function canListPreorder(offer:PreorderTerms&{claimed:number},published:boolean,now=new Date()){
 return published&&offer.isActive&&offer.closesOn>=preorderToday(now)&&preorderQuantity(1,offer.claimed,offer.limit);
}
