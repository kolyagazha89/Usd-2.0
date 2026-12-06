import {overdueEquipment} from './pending-equipment-policy.ts';
export type MemberEvent={id:string;kind:'equipment'|'inspection'|'result';title:string;description:string;registrationId:string;date:string};
export function memberEvents(registrations:any[],now=new Date()):MemberEvent[]{
 const events:MemberEvent[]=[];
 for(const r of registrations){
  if(!r?.id||r.status!=='ACTIVE'||r.stage?.isDeleted===true||r.stage?.status==='CANCELLED')continue;
  const name=r.stage?.name||'Этап USD',date=String(r.stage?.date??'');
  if(overdueEquipment([r],null,now))events.push({id:r.id+'-equipment',kind:'equipment',title:'Не заполнено оборудование',description:name+' · требуется подтверждение конфигурации',registrationId:r.id,date});
  const status=(r.stageInspection??r.inspection)?.status;
  if(status==='PASSED'||status==='FAILED')events.push({id:r.id+'-inspection',kind:'inspection',title:status==='PASSED'?'Инспекция пройдена':'Инспекция не пройдена',description:name,registrationId:r.id,date});
  if(r.stage?.resultsPublishedAt&&['PUBLISHED','COMPLETED'].includes(r.stage.status)&&Array.isArray(r.results)&&r.results.length)events.push({id:r.id+'-result',kind:'result',title:'Результаты опубликованы',description:name+' · доступна карточка участия',registrationId:r.id,date:String(r.stage.resultsPublishedAt)});
 }
 const priority=(e:MemberEvent)=>e.kind==='equipment'?0:1;
 return events.sort((a,b)=>priority(a)-priority(b)||b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
}
