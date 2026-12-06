import {useState} from 'react';
import {CalendarDays} from 'lucide-react';
import {stageCalendarFile} from './stage-calendar-file';
export default function StageCalendarDownload({stage}:{stage:any}){
 const [error,E]=useState('');
 if(!stageCalendarFile(stage))return null;
 const save=()=>{try{E('');const content=stageCalendarFile(stage);if(!content)return;const url=URL.createObjectURL(new Blob([content],{type:'text/calendar;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='USD-stage.ics';document.body.append(a);try{a.click()}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}}catch{E('Не удалось создать файл календаря')}};
 return <><button type="button" className="public-stage-secondary" onClick={save}><CalendarDays size={16}/>В календарь</button>{error&&<small role="alert">{error}</small>}</>;
}
