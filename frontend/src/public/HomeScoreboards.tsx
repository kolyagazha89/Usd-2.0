import {ArrowUpRight, ChevronLeft, ChevronRight} from 'lucide-react';
import LiveActivity from './LiveActivity';
import {useEffect,useRef,useState,type MouseEvent,type PointerEvent} from 'react';
import {publicResultUnit,publicResultValue} from '../public-result-utils';
import {carName,personName} from './premium-model';
import {getPublicEntityPhotoUrl} from './public-entity-photo-url';
import {publicEntityPhotoSource} from './photo-source';
import {Link,Photo} from './PremiumUI';
import {groupLiveDirections,groupLiveByClass,otherHomepageRecords,recordHolderName,resultClass,resultEntryNumber} from './home-results-model';

/** Drag with a mouse or swipe on touch devices. Vertical page/list scrolling
 * remains native; only deliberate horizontal movement changes the slide. */
function useCarouselSwipe(onSwipe:(delta:number)=>void){
 const origin=useRef<{id:number;x:number;y:number}|null>(null);
 const cancelClick=useRef(false);
 return {
  onPointerDown:(event:PointerEvent<HTMLDivElement>)=>{
   if(event.pointerType==='mouse'&&event.button!==0)return;
   origin.current={id:event.pointerId,x:event.clientX,y:event.clientY};
   cancelClick.current=false;
  },
  onPointerUp:(event:PointerEvent<HTMLDivElement>)=>{
   const start=origin.current;origin.current=null;
   if(!start||start.id!==event.pointerId)return;
   const dx=event.clientX-start.x,dy=event.clientY-start.y;
   if(Math.abs(dx)<45||Math.abs(dx)<Math.abs(dy)*1.3)return;
   cancelClick.current=true;
   onSwipe(dx<0?1:-1);
  },
  onPointerCancel:()=>{origin.current=null},
  onClickCapture:(event:MouseEvent<HTMLDivElement>)=>{
   // Dragging a record link must not open the record page.
   if(cancelClick.current){event.preventDefault();event.stopPropagation();cancelClick.current=false}
  },
 };
}

function CarouselControls({label, position, total, move}: {
 label: string; position: number; total: number; move: (delta: number) => void;
}) {
 return <div className="usd-carousel-controls" role="group" aria-label={label}>
  <button type="button" className="u-btn u-quiet" aria-label="Предыдущий слайд" onClick={()=>move(-1)}><ChevronLeft size={20} aria-hidden/></button>
  <span>{position + 1} / {total}</span>
  <button type="button" className="u-btn u-quiet" aria-label="Следующий слайд" onClick={()=>move(1)}><ChevronRight size={20} aria-hidden/></button>
 </div>;
}

export function HomeResultRow({row,winner=false}:{row:any;winner?:boolean}){
 const participant=row.participant??row.registration?.participant??row.result?.registration?.participant;
 const cls=resultClass(row),car=row.car??row.registration?.car??row.result?.registration?.car;
 const number=resultEntryNumber(row);
 const place=Number(row.place??row.position);
 const direction=String(cls.direction?.name??'').trim();
 const url=participant?.id&&participant?.publicProfileAvailable===true?'/participants/'+encodeURIComponent(participant.id):'/results';
 const value=row.value??row.result?.value??row.score;
 return <Link to={url} className="usd-score-row">
  <span className="usd-score-place"><b>{Number.isInteger(place)&&place>0?place:'—'}</b><small>МЕСТО</small></span>
  {winner&&<span className="usd-winner-class">{direction&&<span>{direction}</span>}{cls.name||'Класс не указан'}</span>}
  <Photo kind="participant" src={publicEntityPhotoSource('PARTICIPANT_PHOTO',participant,getPublicEntityPhotoUrl)} alt={personName(participant)} className="usd-score-avatar" fallback={<img src="/usd/usd-original.png" alt="" aria-hidden="true"/>}/>
  <span className="usd-score-identity">
   <b>{personName(participant)}</b>
   <small>{number!==null?'№ '+String(number).padStart(3,'0')+' · ':''}{winner?carName(car):cls.name||'Класс не указан'}</small>
   {!winner&&<small>{carName(car)}</small>}
  </span>
  <strong className="usd-score-value">{publicResultValue(value)}<small>{publicResultUnit(row.unit??cls.unit,cls)}</small></strong>
 </Link>;
}

export function LiveClassCarousel({rows,stageClasses=[]}:{rows:any[];stageClasses?:any[]}){
 const groups=groupLiveDirections(rows,stageClasses);
 const [selected,setSelected]=useState('');
 const active=groups.find(g=>g.key===selected)??groups[0];
 if(!active)return null;
 return <div className="usd-live-directions">
  <LiveActivity rows={rows}/>
  <div className="usd-live-direction-picker" role="group" aria-label="Направления LIVE">
   {groups.map(g=><button key={g.key} type="button" aria-pressed={g.key===active.key} onClick={()=>setSelected(g.key)}>
    <strong>{g.label}</strong><small>{g.rows.length} {g.rows.length===1?'результат':g.rows.length>=2&&g.rows.length<=4?'результата':'результатов'}</small>
   </button>)}
  </div>
  {active.rows.length?<DirectionClassCarousel key={active.key} rows={active.rows} directionLabel={active.label}/>:<div className="usd-live-direction-empty" role="status"><strong>{active.label}</strong><span>Первые результаты появятся после внесения и публикации замеров.</span></div>}
 </div>;
}

function DirectionClassCarousel({rows,directionLabel}:{rows:any[];directionLabel:string}){
 const groups=groupLiveByClass(rows),[index,setIndex]=useState(0);
 const keys=groups.map(g=>g.key).join('|');
 useEffect(()=>setIndex(0),[keys]);
 const move=(delta:number)=>setIndex(i=>(i+delta+groups.length)%groups.length);
 const swipe=useCarouselSwipe(delta=>{if(groups.length>1)move(delta)});
 const group=groups[index%groups.length];
 if(!group)return null;
 return <div className="usd-live-carousel" aria-label={'Результаты по классам · '+directionLabel}>
  <div className="usd-live-class-heading">
   <div><small>{directionLabel}</small><h3>{group.name}</h3><span>{group.rows.length} {group.rows.length===1?'результат':group.rows.length<5?'результата':'результатов'}</span></div>
   {groups.length>1&&<span className="usd-carousel-position" aria-label={`Класс ${index%groups.length+1} из ${groups.length}`}>{index%groups.length+1} / {groups.length}</span>}
  </div>
  <div className="usd-carousel-viewport" role="group" tabIndex={groups.length>1?0:undefined} aria-label="Табло по классам: свайп влево или вправо, стрелки клавиатуры" {...swipe} onKeyDown={event=>{if(event.target!==event.currentTarget||groups.length<2)return;if(event.key==='ArrowRight'||event.key==='ArrowLeft'){event.preventDefault();move(event.key==='ArrowRight'?1:-1)}}}>
   <div className="usd-carousel-track" style={{transform:`translate3d(-${index%groups.length*100}%,0,0)`}}>
    {groups.map(g=><div key={g.key} className="usd-carousel-slide" aria-hidden={g.key!==group.key} inert={g.key!==group.key}>
     <div className="usd-live-class-entries">{g.rows.map((r:any,i:number)=><HomeResultRow key={r.id??i} row={r}/>)}</div>
    </div>)}
   </div>
  </div>
  {groups.length>1&&<CarouselControls label="Листать классы" position={index%groups.length} total={groups.length} move={move}/>}
 </div>;
}

/** A full-width podium carousel: three records on desktop, two on phones.
 * Change the page size with the viewport so mobile never renders a single
 * skinny three-column strip or a vertically stacked trio.
 */
export function RecordMinis({rows,bestId}:{rows:any[];bestId:string}){
 const records=otherHomepageRecords(rows,bestId);
 const [perPage,setPerPage]=useState(3);
 const [page,setPage]=useState(0);
 const keys=records.map(r=>r.id).join('|');
 const total=Math.ceil(records.length/perPage);
 useEffect(()=>{
  const media=window.matchMedia('(max-width: 680px)');
  const update=()=>setPerPage(media.matches?2:3);
  update();
  media.addEventListener('change',update);
  return ()=>media.removeEventListener('change',update);
 },[]);
 useEffect(()=>setPage(0),[keys,perPage]);
 const move=(delta:number)=>setPage(p=>(p+delta+total)%total);
 const swipe=useCarouselSwipe(delta=>{if(total>1)move(delta)});
 if(!records.length)return null;
 const current=page%Math.max(1,total);
 return <div className="usd-record-carousel usd-record-podium" data-columns={perPage}>
  <div className="usd-record-podium__heading">
   <span>ЕЩЁ РЕКОРДЫ USD</span>
   <small>Лучшие результаты по классам</small>
  </div>
  <div className="usd-record-viewport" role="group" tabIndex={total>1?0:undefined} aria-label="Карусель рекордов: свайп влево или вправо, стрелки клавиатуры" aria-live="off" {...swipe} onKeyDown={event=>{if(event.target!==event.currentTarget||total<2)return;if(event.key==='ArrowRight'||event.key==='ArrowLeft'){event.preventDefault();move(event.key==='ArrowRight'?1:-1)}}}>
   <div className="usd-record-track" style={{transform:`translate3d(-${current*100}%,0,0)`}}>
    {Array.from({length:total},(_,slide)=><div key={slide}
     className="u-record-minis usd-record-slide usd-record-podium__grid"
     aria-hidden={slide!==current} inert={slide!==current}>
     {records.slice(slide*perPage,slide*perPage+perPage).map(r=>{
      const cls=resultClass(r);
      return <Link key={r.id} to="/records" className="usd-record-podium__card">
       <span className="usd-record-podium__direction">{cls.direction?.name||'USD'}</span>
       <b className="usd-record-podium__number">{publicResultValue(r.value)}<small>{publicResultUnit(cls.unit??r.unit,cls)}</small></b>
       <span className="usd-record-podium__class">{cls.name||'Класс не указан'}</span>
       <span className="usd-record-podium__holder">{recordHolderName(r)}</span>
       <ArrowUpRight className="usd-record-podium__corner" size={16} aria-hidden/>
      </Link>;
     })}
    </div>)}
   </div>
  </div>
  {total>1&&<CarouselControls label="Листать рекорды" position={current} total={total} move={move}/>}
 </div>;
}
