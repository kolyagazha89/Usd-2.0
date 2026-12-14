import {BadRequestException} from '@nestjs/common';
export function supplierLabel(value:string){
 const name=typeof value==='string'?value.trim().replace(/ +/g,' '):'';
 if(!name||name.length>120||/[\x00-\x1f\x7f]/.test(name))throw new BadRequestException('Укажите название поставщика.');
 return {name,nameKey:name.normalize('NFKC').toLocaleLowerCase('ru').replaceAll('ё','е').slice(0,120)};
}
export function batchReference(value:string,date:string,now=Date.now()){
 const code=typeof value==='string'?value.trim().toUpperCase():'';
 const ms=typeof date==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(date)?Date.parse(date+'T00:00:00Z'):NaN;
 if(!/^[A-ZА-ЯЁ0-9][A-ZА-ЯЁ0-9_/-]{0,63}$/u.test(code)||!Number.isFinite(ms)||ms>now||new Date(ms).toISOString().slice(0,10)!==date){
  throw new BadRequestException('Проверьте код партии и дату фактического прихода.');
 }
 return {batchCode:code,receivedOn:date};
}
