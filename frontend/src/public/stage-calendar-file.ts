import {stageStartTimestamp} from './premium-model.ts';
import type {StageScheduleFields} from './stage-schedule-view.ts';
const escapeText=(value:unknown)=>String(value??'').replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'');
const stamp=(date:Date)=>date.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
function fold(line:string){
 const encoder=new TextEncoder();let out='',size=0;
 for(const character of line){const bytes=encoder.encode(character).length;if(size+bytes>75){out+='\r\n ';size=1}out+=character;size+=bytes}
 return out;
}
type Stage=StageScheduleFields&{id?:string;name?:string;status?:string;isDeleted?:boolean;city?:string;venue?:string;address?:string};
export function stageCalendarFile(stage:Stage,now=new Date()):string|null{
 if(!stage.id||stage.status!=='PUBLISHED'||stage.isDeleted===true||!Number.isFinite(now.getTime()))return null;
 const start=stageStartTimestamp(stage);if(start===null||start%1000!==0)return null; // RFC 5545 cannot represent fractional seconds; do not silently round.
 return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//USD//Competition calendar//RU','CALSCALE:GREGORIAN','METHOD:PUBLISH','BEGIN:VEVENT','UID:'+encodeURIComponent(stage.id)+'@usd-russia.ru','DTSTAMP:'+stamp(now),'DTSTART:'+stamp(new Date(start)),'SUMMARY:'+escapeText(stage.name||'Этап USD'),'LOCATION:'+escapeText([stage.city,stage.venue,stage.address].filter(Boolean).join(', ')),'DESCRIPTION:'+escapeText('Проверьте актуальные дату, время и место на сайте USD перед выездом.'),'URL:https://usd-russia.ru/stages/'+encodeURIComponent(stage.id),'END:VEVENT','END:VCALENDAR'].map(fold).join('\r\n')+'\r\n';
}
