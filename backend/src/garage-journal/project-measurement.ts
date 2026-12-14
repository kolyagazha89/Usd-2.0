import {BadRequestException} from '@nestjs/common';

export type ProjectReading={unit:'DB'|'MPS';value:number;frequency:number|null;device:string;conditions:string};

function object(value:unknown){
 if(!value||typeof value!=='object'||Array.isArray(value))throw new BadRequestException('Проверьте данные этапа и замеров');
 return value as Record<string,unknown>;
}
function text(value:unknown,max:number,label:string,required=false){
 if(value==null&&!required)return '';
 if(typeof value!=='string')throw new BadRequestException(label);
 const normalized=value.trim();
 if((required&&!normalized)||normalized.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(normalized))throw new BadRequestException(label);
 return normalized;
}
function versionId(value:unknown){
 if(value==null||value==='')return null;
 if(typeof value!=='string'||!/^[a-z0-9_-]{1,128}$/i.test(value))throw new BadRequestException('Выберите версию системы');
 return value;
}
function reading(raw:unknown,version:string|null,when:string):ProjectReading|null{
 if(raw==null)return null;
 if(!version)throw new BadRequestException('Для замера «'+when+'» выберите версию системы');
 const {unit,value,frequency,device,conditions}=object(raw);
 if(unit!=='DB'&&unit!=='MPS')throw new BadRequestException('Укажите дБ или м/с');
 const max=unit==='DB'?220:150;
 if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>max||Math.round(value*1000)/1000!==value){
  throw new BadRequestException('Проверьте значение замера: от 0 до '+max+', не более трёх знаков после запятой');
 }
 if(frequency!=null&&(typeof frequency!=='number'||!Number.isFinite(frequency)||frequency<1||frequency>20000||
  Math.round(frequency*100)/100!==frequency)){
  throw new BadRequestException('Проверьте частоту: от 1 до 20 000 Гц, не более двух знаков после запятой');
 }
 return {unit,value,frequency:frequency??null,device:text(device,80,'Укажите измерительный прибор',true),
  conditions:text(conditions,240,'Сократите условия замера до 240 символов')};
}
export function normalizeProjectStep(raw:unknown){
 const input=object(raw),date=input.happenedOn;
 if(typeof date!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(date))throw new BadRequestException('Выберите дату этапа');
 const parsed=new Date(date+'T00:00:00Z');
 if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)throw new BadRequestException('Такой даты нет');
 const beforeVersionId=versionId(input.beforeVersionId),afterVersionId=versionId(input.afterVersionId);
 return {title:text(input.title,120,'Укажите заголовок этапа до 120 символов',true),happenedOn:date,
  note:text(input.note,1200,'Сократите описание до 1200 символов'),beforeVersionId,afterVersionId,
  before:reading(input.before,beforeVersionId,'до'),after:reading(input.after,afterVersionId,'после')};
}
const compare=(value:string)=>value.trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru');
export function projectDelta(before:ProjectReading|null,after:ProjectReading|null){
 if(!before||!after||before.unit!==after.unit||before.frequency!==after.frequency||
  (before.unit==='DB'&&before.frequency===null)||!compare(before.conditions)||
  compare(before.device)!==compare(after.device)||compare(before.conditions)!==compare(after.conditions))return null;
 return {value:(Math.round(after.value*1000)-Math.round(before.value*1000))/1000,unit:before.unit};
}
export function readProjectReading(raw:unknown):ProjectReading|null{
 try{return reading(raw,'snapshot','личный')}catch{return null}
}
