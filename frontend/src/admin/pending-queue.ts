import {isBassRaceStageOption} from '../participant/registration-classes.ts';
import {judgingDirectionKey,judgingResultLink,matchesJudgeSearch} from './results-operations-model.ts';
type Row=Record<string,any>;
export type PendingGroup={id:string;name:string;rows:Row[]};
export type QueueRow={id:string;registrationId:string;groupId:string;direction:string;directionKey:string;className:string;number:number|null;name:string;car:string;plate:string;registration:Row;registrationClass:Row};
export function pendingQueue(groups:PendingGroup[],direction:string,search:string):QueueRow[]{
 return groups.filter(g=>direction==='ALL'||g.id===direction).flatMap(g=>g.rows.flatMap(row=>{
  const r=row.registration,c=row.registrationClass;if(!r?.id||!c?.id||!c.class)return [];
  const n=Number(c.number?.number??r.participantNumber),number=Number.isSafeInteger(n)&&n>0?n:null;
  // A number query must match this entry's sticker, not another BassRace sticker.
  const term=search.trim(),numeric=/^[№#]?\s*(\d+)$/.exec(term);
  if(numeric?number!==Number(numeric[1]):!matchesJudgeSearch({...r,classes:[c]},term))return [];
  return [{id:String(row.id),registrationId:r.id,groupId:g.id,direction:g.name,directionKey:judgingDirectionKey(c),className:c.class.name??'Класс',number,name:[r.participant?.lastName,r.participant?.firstName,r.participant?.middleName].filter(Boolean).join(' '),car:[r.car?.brand,r.car?.model].filter(Boolean).join(' '),plate:r.car?.registrationNumber??'',registration:r,registrationClass:c}];
 })).sort((a,b)=>(a.number??Infinity)-(b.number??Infinity)||a.name.localeCompare(b.name,'ru')||a.id.localeCompare(b.id));
}
export function queueResultPath(stageId:string,row:QueueRow){
 if(!row.directionKey||isBassRaceStageOption(row.registrationClass))return null;
 return judgingResultLink(stageId,row.registrationId)+'&judgingDirection='+encodeURIComponent(row.directionKey);
}
function cell(value:unknown){
 let text=String(value??'');
 if(/^[\s\u0000-\u001f]*[=+\-@]/.test(text)||/^[\t\r\n]/.test(text))text="'"+text;
 return '"'+text.replaceAll('"','""')+'"';
}
export function queueCsv(rows:QueueRow[]){
 return '\ufeff'+[['Направление','Класс','Номер','Участник','Автомобиль','Госномер'],...rows.map(r=>[r.direction,r.className,r.number??'',r.name,r.car,r.plate])].map(row=>row.map(cell).join(';')).join('\r\n')+'\r\n';
}
