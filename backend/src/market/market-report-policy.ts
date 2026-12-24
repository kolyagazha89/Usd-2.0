import {BadRequestException} from '@nestjs/common';

export function stockReportFilter(value?:string){
 if(value===undefined||value==='')return null;
 if(!/^(0|[1-9]\d{0,3})$/.test(value))throw new BadRequestException('Укажите порог остатка от 0 до 9999.');
 return Number(value);
}
export function csvCell(value:string|number){
 if(typeof value==='number')return String(value);
 const content=/^[\s\ufeff]*[=+\-@]/.test(value)||/^[\t\r\n]/.test(value)?"'"+value:value;
 return '"'+content.replaceAll('"','""')+'"';
}
