import {useState} from 'react';
import {Download} from 'lucide-react';
import type {Point} from '../public/athlete-model';
import {memberSportCsv} from './member-sport-export';
export default function MemberSportExport({points}:{points:Point[]}){
 const [year,Y]=useState(''),[error,E]=useState('');
 const years=[...new Set(points.flatMap(p=>typeof p.year==='number'?[p.year]:[]))].sort((a,b)=>b-a);
 const selected=years.some(y=>String(y)===year)?year:'',count=points.filter(p=>!selected||String(p.year)===selected).length;
 if(!points.length)return null;
 const save=()=>{try{E('');const url=URL.createObjectURL(new Blob([memberSportCsv(points,selected)],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='USD-my-results'+(selected?'-'+selected:'')+'.csv';document.body.append(a);try{a.click()}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}}catch{E('Не удалось скачать результаты')}};
 return <details className="ath-panel usd-sport-insights"><summary>Экспорт моей спортивной истории</summary><p>Только опубликованные результаты ваших активных заявок, в том числе по скрытым автомобилям. Файл останется на вашем устройстве.</p><label>Сезон<select value={selected} onChange={e=>Y(e.target.value)}><option value="">Все сезоны</option>{years.map(y=><option key={y}>{y}</option>)}</select></label><button type="button" className="secondary-button compact" disabled={!count} onClick={save}><Download size={16}/> Скачать результаты CSV ({count})</button>{error&&<p role="alert">{error}</p>}</details>;
}
