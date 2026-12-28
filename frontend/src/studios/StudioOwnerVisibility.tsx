import {useEffect,useId,useRef,useState} from 'react';
import {apiPatch,readFreshStudioCabinet} from '../api';
import {verifiedStudioCabinet,verifiedStudioVisibilityReceipt} from './studio-save-receipt';
import {
 asStudioVisibilitySnapshot,canChangeStudioVisibility,isStudioPubliclyVisible,studioVisibilityChanged,studioVisibilityState,visibilityErrorStatus,
 type StudioVisibilityChange,type StudioVisibilitySnapshot,
} from './studio-owner-visibility-model';
import './studio-owner-visibility.css';

type Props<T extends StudioVisibilitySnapshot>={
 cabinetUrl:string;snapshot:T;disabled?:boolean;onCommitted:(next:T)=>void;onBusyChange?:(pending:boolean)=>void;
};
type Intent={hidden:boolean;revision:string};
type Feedback={error?:string;notice?:string;unknown?:boolean};

export default function StudioOwnerVisibility<T extends StudioVisibilitySnapshot>({cabinetUrl,snapshot,disabled=false,onCommitted,onBusyChange}:Props<T>){
 const title=useId(),confirmTitle=useId();
 const actionRef=useRef<HTMLButtonElement>(null),confirmRef=useRef<HTMLButtonElement>(null),focus=useRef<'action'|'confirm'|null>(null);
 const [intent,setIntent]=useState<Intent|null>(null),[pending,setPending]=useState(false),[feedback,setFeedback]=useState<Feedback>({});
 const sequence=useRef(0),working=useRef(false);
 const listeners=useRef({onCommitted,onBusyChange});listeners.current={onCommitted,onBusyChange};
 const status=studioVisibilityState(snapshot),ownerHidden=snapshot.ownerHidden===true,canManage=canChangeStudioVisibility(snapshot);
 const currentIntent=canManage&&status!=='moderated'&&!(snapshot.ownerPublicProfile===false&&intent?.hidden===false)&&intent?.revision===snapshot.revision?intent:null;
 useEffect(()=>()=>{sequence.current++;if(working.current){working.current=false;listeners.current.onBusyChange?.(false)}},[cabinetUrl]);
 useEffect(()=>{
  if(pending||disabled||!focus.current)return;
  const target=focus.current==='confirm'?confirmRef.current:actionRef.current;
  if(target){focus.current=null;target.focus({preventScroll:true})}
 },[currentIntent,pending,disabled]);
 if(!canManage)return null;
 const revision=snapshot.revision!;
 const otherBusy=disabled&&!pending;
 const publishText=status==='owner-hidden'?'Показать студию':'Скрыть студию';
 function closeIntent(){focus.current='action';setIntent(null)}
 function accept(next:T){
  listeners.current.onCommitted(next);
  const oldVisible=isStudioPubliclyVisible(snapshot),newVisible=isStudioPubliclyVisible(next);
  if(oldVisible!==newVisible||snapshot.ownerHidden!==next.ownerHidden){
   const detail:StudioVisibilityChange={id:next.id,visible:newVisible,ownerHidden:next.ownerHidden===true,version:next.ownerVisibilityVersion};
   window.dispatchEvent(new CustomEvent(studioVisibilityChanged,{detail}));
  }
 }
 async function readback():Promise<T>{
  const current=await readFreshStudioCabinet<{items:unknown[]}>();
  // This response replaces the complete editor cabinet, not just its
  // visibility badge. An authoritative GET must include both work lists.
  if(Array.isArray(current?.items))for(const item of current.items){
   const valid=asStudioVisibilitySnapshot<T>(item,snapshot.id);
   if(valid&&verifiedStudioCabinet(item,snapshot.id,true)&&
      typeof valid.ownerVisibilityVersion==='number'&&Number.isSafeInteger(valid.ownerVisibilityVersion)&&
      valid.ownerVisibilityVersion>=(snapshot.ownerVisibilityVersion??0))return valid;
  }
  throw new Error('Visibility response unavailable');
 }
 function start(){
  if(otherBusy||working.current)return;
  working.current=true;setPending(true);listeners.current.onBusyChange?.(true);
  return ++sequence.current;
 }
 function end(id:number){if(sequence.current===id){working.current=false;setPending(false);listeners.current.onBusyChange?.(false)}}
 async function refresh(){
  const id=start();if(id===undefined)return;
  setFeedback({unknown:true});
  try{const next=await readback();if(sequence.current===id){accept(next);closeIntent();setFeedback({notice:'Видимость сверена.'});}}
  catch{if(sequence.current===id)setFeedback({error:'Не удалось проверить видимость. Повторите после восстановления связи.',unknown:true})}
  finally{end(id)}
 }
 async function commit(request:Intent){
  if(otherBusy||status==='moderated'||feedback.unknown||currentIntent!==request)return;
  const id=start();if(id===undefined)return;
  setFeedback({});
  try{
   const output=await apiPatch<unknown>(cabinetUrl+'/visibility',request);
   if(sequence.current!==id)return;
   const next=asStudioVisibilitySnapshot<T>(output,snapshot.id);
   // A successful HTTP status or a plausible visibility bit alone is not
   // evidence that the full private cabinet and shared revision are current.
   // PATCH legitimately omits the archive; GET never may.
   if(!next||!verifiedStudioVisibilityReceipt(output,snapshot,snapshot.id,request.hidden))throw new Error('Visibility not confirmed');
   accept(next);closeIntent();setFeedback({notice:request.hidden?'Студия скрыта.':
    isStudioPubliclyVisible(next)?'Студия снова в каталоге.':'Ваше скрытие снято. Публикация пока недоступна.'});
  }catch(error){
   if(sequence.current!==id)return;
   const code=visibilityErrorStatus(error);
   if(code!==undefined&&code<500&&![403,404,408,409].includes(code)){
    setFeedback({error:'Не удалось изменить видимость. Попробуйте ещё раз.'});return;
   }
   try{
    const next=await readback();
    if(sequence.current!==id)return;
    accept(next);closeIntent();
    if(code===409)setFeedback({error:'Кабинет изменился в другой вкладке. Проверьте текущий статус.'});
    else if(next.ownerHidden===request.hidden)setFeedback({notice:'Видимость сверена.'});
    else setFeedback({error:'Изменение не подтверждено. Проверьте текущий статус и повторите при необходимости.'});
   }catch{if(sequence.current===id){closeIntent();setFeedback({error:'Не удалось подтвердить, изменилась ли видимость. Сначала проверьте статус.',unknown:true})}}
  }finally{end(id)}
 }
 return <section className="usd-studio-visibility" aria-labelledby={title} aria-busy={pending}>
  <header className="usd-studio-visibility-head">
   <h4 id={title}>Видимость студии</h4>
   <span className="usd-studio-visibility-state" data-state={feedback.unknown?'unknown':status}>
    {feedback.unknown?'Проверьте статус':status==='visible'?'В каталоге':status==='owner-hidden'?'Скрыта вами':status==='profile-hidden'?'Закрытый профиль':'Публикация недоступна'}
   </span>
  </header>
  <p>{feedback.unknown?'Дождитесь проверки сервера. Карточку повторно не меняем.':status==='moderated'
   ?(ownerHidden?'Администрация отключила публикацию. Ваше скрытие тоже сохранено.':'Администрация отключила публикацию. Показать студию из кабинета пока нельзя.')
   :status==='owner-hidden'?'Посетители не видят карточку и опубликованные работы. В кабинете всё сохранилось.'
    :status==='profile-hidden'?'Студия скрыта, пока профиль участника закрыт. Вы можете отдельно оставить студию скрытой и после открытия профиля.':'Посетители видят карточку и опубликованные работы. Студию можно временно скрыть.'}</p>
  {feedback.error&&<p className="usd-studio-visibility-error" role="alert">{feedback.error}</p>}
  {feedback.notice&&<p role="status">{feedback.notice}</p>}
  {feedback.unknown?<button type="button" className="u-btn u-quiet" onClick={()=>void refresh()} disabled={pending||otherBusy}>{pending?'Проверяем…':'Проверить видимость'}</button>:
   status==='moderated'||snapshot.ownerPublicProfile===false&&ownerHidden?null:currentIntent?<div className="usd-studio-visibility-confirm" role="group" aria-labelledby={confirmTitle}>
    <p id={confirmTitle}>{currentIntent.hidden?'Скрыть карточку и её работы из публичного каталога USD?':'Снова показать карточку и уже опубликованные работы? Черновики не будут опубликованы.'}</p>
    <div className="usd-studio-visibility-actions">
     <button ref={confirmRef} type="button" className="u-btn u-quiet" disabled={pending||otherBusy} onClick={()=>void commit(currentIntent)}>
      {pending?'Сохраняем…':currentIntent.hidden?'Подтвердить скрытие':'Подтвердить показ'}
     </button>
     <button type="button" className="u-btn u-quiet" disabled={pending||otherBusy} onClick={closeIntent}>Отмена</button>
    </div>
   </div>:<button ref={actionRef} type="button" className="u-btn u-quiet" disabled={pending||otherBusy}
    onClick={()=>{focus.current='confirm';setFeedback({});setIntent({hidden:!ownerHidden,revision})}}>{publishText}</button>}
 </section>;
}
