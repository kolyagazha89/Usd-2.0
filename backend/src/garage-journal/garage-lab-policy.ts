import {BadRequestException} from '@nestjs/common';
import {readProjectReading} from './project-measurement';
export function laboratorySource(value:string){
 const input=typeof value==='string'?value.trim():'';
 try{
  const url=new URL(input);
  if(input.length>500||/\s|\\/.test(input)||url.protocol!=='https:'||url.username||url.password||
   !/^[a-z0-9][a-z0-9.-]*\.[a-z][a-z0-9-]*$/i.test(url.hostname)||/\.(?:local|localhost|internal|test)$/i.test(url.hostname))throw Error();
  return url.href;
 }catch{throw new BadRequestException('Укажите HTTPS-ссылку на подтверждение без реквизитов доступа.')}
}
export function labMeasurement(raw:unknown,label:string|null){
 const reading=readProjectReading(raw);
 if(!label||label.length>180||!reading||!reading.conditions.trim()||reading.unit==='DB'&&reading.frequency===null){
  throw new BadRequestException('Для подтверждения нужны сохранённый замер, версия системы, прибор и условия. Для дБ укажите частоту.');
 }
 return {reading,systemLabel:label};
}
