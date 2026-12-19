import {ArrowDown,ArrowUp,Ellipsis,Trash2} from 'lucide-react';
import {useEffect,useId,useRef,useState} from 'react';

/** Commands belong to the editing toolbar, never between the lines being written. */
export default function JournalFragmentActions({index,description,available,canMoveUp,canMoveDown,move,remove}:{
 index:number;description:string;available:boolean;canMoveUp:boolean;canMoveDown:boolean;move:(direction:number)=>void;remove:()=>void;
}){
 const [open,setOpen]=useState(false),[confirm,setConfirm]=useState(false);
 const keyboard=useRef(false);
 const wrap=useRef<HTMLDivElement>(null),toggle=useRef<HTMLButtonElement>(null),id=useId();
 const close=()=>{setOpen(false);setConfirm(false)};
 useEffect(()=>{close()},[index,available]);
 useEffect(()=>{
  if(!open)return;
  const outside=(event:Event)=>{if(event.target instanceof Node&&!wrap.current?.contains(event.target))close()};
  const escape=(event:globalThis.KeyboardEvent)=>{if(!event.isComposing&&event.key==='Escape'&&!wrap.current?.contains(event.target as Node)){close()}};
  document.addEventListener('pointerdown',outside,true);document.addEventListener('focusin',outside);document.addEventListener('keydown',escape);
  return()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',outside);document.removeEventListener('keydown',escape)};
 },[open]);
 return <div ref={wrap} className="journal-fragment-menu" onKeyDown={event=>{
  if(event.key==='Escape'&&open){event.preventDefault();event.stopPropagation();close();toggle.current?.focus({preventScroll:true})}
 }}>
  <button type="button" className="secondary-button" ref={toggle} disabled={!available} aria-expanded={open&&available}
   aria-controls={open&&available?id:undefined} aria-label="Действия с фрагментом" title="Действия с фрагментом"
   onClick={event=>{if(open)close();else{keyboard.current=event.detail===0;setOpen(true)}}}><Ellipsis size={18}/></button>
  {open&&available&&<div id={id} role="group" aria-label={'Действия с фрагментом '+(index+1)} className="journal-fragment-sheet">
   {confirm?<><p>Удалить фрагмент {index+1}?<small>{description}</small></p><button type="button" onClick={()=>{close();remove()}}>Удалить фрагмент</button>
    <button type="button" autoFocus={keyboard.current} onClick={()=>{close();if(keyboard.current)toggle.current?.focus({preventScroll:true})}}>Оставить</button></>:<>
    <button type="button" disabled={!canMoveUp} aria-label={'Переместить блок '+(index+1)+' выше'} onClick={()=>{close();move(-1)}}><ArrowUp size={16}/>Выше</button>
    <button type="button" disabled={!canMoveDown} aria-label={'Переместить блок '+(index+1)+' ниже'} onClick={()=>{close();move(1)}}><ArrowDown size={16}/>Ниже</button>
    <button type="button" aria-label={'Удалить блок '+(index+1)} onClick={()=>setConfirm(true)}><Trash2 size={16}/>Удалить</button>
   </>}
  </div>}
 </div>;
}
