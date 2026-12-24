import {BadRequestException,ConflictException} from '@nestjs/common';

const dayMs=86_400_000,moscowOffset=3*3_600_000;
const zone=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'});
const iso=(date:Date)=>date.toISOString().slice(0,10);
function calendar(value:string){
 if(!/^20[2-9][0-9]-\d\d-\d\d$/.test(value))throw new BadRequestException('Укажите календарную дату.');
 const instant=new Date(value+'T00:00:00.000Z');
 if(!Number.isFinite(instant.getTime())||iso(instant)!==value)throw new BadRequestException('Указана несуществующая дата.');
 return instant;
}
export function settlementRange(rawFrom:string|undefined,rawTo:string|undefined,now=new Date()){
 const today=zone.format(now);
 const to=rawTo??today,end=calendar(to);
 const from=rawFrom??iso(new Date(end.getTime()-29*dayMs)),begin=calendar(from);
 const days=1+(end.getTime()-begin.getTime())/dayMs;
 if(days<1)throw new BadRequestException('Начальная дата позже конечной.');
 if(days>92)throw new BadRequestException('Выберите не больше 92 дней.');
 if(to>today)throw new BadRequestException('Конечная дата не может быть в будущем.');
 // All accepted dates are 2020 onwards; historical pre-2014 Moscow offsets are not supported.
 return {from,to,days,start:new Date(begin.getTime()-moscowOffset),stop:new Date(end.getTime()+dayMs-moscowOffset)};
}

export type Amounts={approved:number;declined:number;grossMinor:number;refunds:number;refundMinor:number;cancellations?:number;cancelMinor?:number};
export function settlementTotals(rows:Amounts[]){
 const out=rows.reduce<Required<Amounts>>((sum,item)=>({
  approved:sum.approved+item.approved,declined:sum.declined+item.declined,grossMinor:sum.grossMinor+item.grossMinor,
  cancellations:sum.cancellations+(item.cancellations??0),cancelMinor:sum.cancelMinor+(item.cancelMinor??0),
  refunds:sum.refunds+item.refunds,refundMinor:sum.refundMinor+item.refundMinor,
 }),{approved:0,declined:0,grossMinor:0,refunds:0,refundMinor:0,cancellations:0,cancelMinor:0});
 if(!Object.values(out).every(Number.isSafeInteger))throw new ConflictException('Сузьте период сверки.');
 return {...out,netTestMinor:out.grossMinor-out.refundMinor-out.cancelMinor,meanMinor:out.approved?Math.round(out.grossMinor/out.approved):null};
}
