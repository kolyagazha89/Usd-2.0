import {useEffect,useRef,useState} from 'react';
import {liveChanges,liveSnapshot,type LiveChange} from './sport-next';
import {scoreClass,scorePerson,scoreUnit,measurement,scoreKey,officialPlace} from './scoreboard-model';
import {personName} from './premium-model';
import {publicResultValue} from '../public-result-utils';
import './sport-next.css';

export default function LiveActivity({rows}:{rows:any[]}){
 const previous=useRef<ReturnType<typeof liveSnapshot>|null>(null);
 const [changes,setChanges]=useState<LiveChange[]>([]);
 useEffect(()=>{
  const next=liveSnapshot(rows),updates=liveChanges(previous.current,next);
  previous.current=next;
  // Empty or withdrawn results invalidate all previously displayed names and values.
  if(!next.size){setChanges([]);return}
  if(updates.length)setChanges(updates.slice(0,5));
  else setChanges(old=>old.filter(x=>{const current=next.get(x.id);return current&&current.key===scoreKey(x.row)&&current.value===measurement(x.row)&&current.place===officialPlace(x.row)}).map(x=>({...x,row:next.get(x.id)!.row})));
 },[rows]);
 const snapshot=liveSnapshot(rows);
 if(!snapshot.size)return null;
 const visible=changes.filter(x=>{const current=snapshot.get(x.id);return current&&current.key===scoreKey(x.row)&&current.value===measurement(x.row)&&current.place===officialPlace(x.row)}).map(x=>({...x,row:snapshot.get(x.id)!.row}));
 const leaders=[...snapshot.values()].filter(x=>x.place===1).length;
 return <section className="usd-live-activity" aria-label="Сводка опубликованных замеров">
  <ul className="usd-live-summary"><li>Замеров: <strong>{snapshot.size}</strong></li><li>Классов с результатами: <strong>{new Set([...snapshot.values()].map(x=>x.key)).size}</strong></li><li>Первых мест: <strong>{leaders}</strong></li></ul>
  {visible.length>0&&<div className="usd-live-changes"><strong>Последние замеченные изменения</strong><ul>{visible.map(x=><li key={x.id}><span>{personName(scorePerson(x.row))} · {scoreClass(x.row).name||'Класс USD'}</span><strong>{publicResultValue(measurement(x.row))} {scoreUnit(x.row)}</strong><small>{x.kind==='new'?'Новый замер':x.placeDelta!==null&&x.placeDelta>0?'↑ '+x.placeDelta+' поз.':x.placeDelta!==null&&x.placeDelta<0?'↓ '+Math.abs(x.placeDelta)+' поз.':'Обновлён результат'}</small></li>)}</ul><small>Изменения относительно предыдущего снимка на этом устройстве. Места могут меняться до завершения этапа.</small></div>}
 </section>;
}
