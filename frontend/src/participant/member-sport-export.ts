import type {Point} from '../public/athlete-model.ts';
import {publicResultUnit,publicResultValue} from '../public-result-utils.ts';
function cell(value:unknown){
 let text=String(value??'');
 if(/^[\s\u0000-\u001f]*[=+\-@]/.test(text)||/^[\t\r\n]/.test(text))text="'"+text;
 return '"'+text.replaceAll('"','""')+'"';
}
export function memberSportCsv(points:Point[],year:string){
 const rows=points.filter(p=>!year||String(p.year)===year).slice().sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
 return '\ufeff'+[['Сезон','Дата','Этап','Автомобиль','Направление','Класс','Измерение','Единица','Место'],...rows.map(p=>[p.year??'',p.date.slice(0,10),p.stage,p.car,p.direction,p.className,publicResultValue(p.value),publicResultUnit(p.unit,{name:p.className,direction:{name:p.direction}}),p.place??''])].map(row=>row.map(cell).join(';')).join('\r\n')+'\r\n';
}
