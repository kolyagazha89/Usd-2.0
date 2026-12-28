import { useEffect, useRef, useState } from 'react';
import { apiGet, apiPatch } from '../api';
import { ActionConfirmation } from '../ActionConfirmation';
import { PUBLICATION_OPTIONS, coerceChoices, emptyChoices, type PublicationChoices } from './publication-consent-model';
import { canonicalConsentDraft, effectivePublicationVisibility } from './profile-privacy-model';

type ServerState = {
 participantId?: string;
 choices?: unknown;
 currentVersion?: string|null;
 confirmed?: boolean;
 recordedAt?: string|null;
 publicProfileEnabled?: boolean;
 restrictions?: string;
 publicationPendingReview?: boolean;
};
type Snapshot={enabled:boolean;stored:PublicationChoices;version:string|null;confirmed:boolean;recordedAt:string|null;restrictions:string;pendingReview:boolean};
type Draft=NonNullable<ReturnType<typeof canonicalConsentDraft>>;
type Confirmation={draft:Draft;trigger:HTMLElement|null};
const ENDPOINT='/participants/me/publication-consent';

function snapshot(participantId:string,result:ServerState):Snapshot{
 const enabled=effectivePublicationVisibility(participantId,result);
 const version=result.currentVersion;
 const stored=result.choices as Record<string,unknown>|null;
 if(enabled===undefined||typeof result.confirmed!=='boolean'||(version!==null&&typeof version!=='string')||
    !stored||typeof stored!=='object'||!PUBLICATION_OPTIONS.every(({key})=>typeof stored[key]==='boolean')||
    typeof result.restrictions!=='string'||typeof result.publicationPendingReview!=='boolean'||
    (result.confirmed&&typeof result.recordedAt!=='string'))
   throw new Error('Не удалось подтвердить настройки видимости. Обновите страницу.');
 return {enabled,stored:coerceChoices(stored),version,confirmed:result.confirmed,
   recordedAt:result.recordedAt??null,restrictions:result.restrictions,pendingReview:result.publicationPendingReview};
}
const sameSnapshot=(a:Snapshot,b:Snapshot)=>JSON.stringify(a)===JSON.stringify(b);

export default function ParticipantPublicationPreferences({participantId}:{participantId:string}) {
 const [baseline,setBaseline]=useState<Snapshot|null>(null);
 const [choices,setChoices]=useState<PublicationChoices>(emptyChoices);
 const [restrictions,setRestrictions]=useState('');
 const [loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 const [confirmation,setConfirmation]=useState<Confirmation|null>(null);
 const pending=useRef(false),active=useRef(true);
 function apply(next:Snapshot) {
   setBaseline(next);
   // The canonical checkbox reflects actual effective public visibility,
   // not an old affirmative legal choice that may have been hidden.
   setChoices({...next.stored,identity:next.enabled});
   setRestrictions(next.restrictions);
 }
 useEffect(() => {
   let alive=true;active.current=true;
   apiGet<ServerState>(ENDPOINT)
     .then(result=>{if(alive)apply(snapshot(participantId,result))})
     .catch(e=>{if(alive)setError(e instanceof Error?e.message:'Не удалось получить разрешения на публикацию')})
     .finally(()=>{if(alive)setLoaded(true)});
   return()=>{alive=false;active.current=false};
 },[participantId]);

 const freshBaseline=async(expected:Snapshot)=>{
   const current=snapshot(participantId,await apiGet<ServerState>(ENDPOINT));
   if(!active.current)return false;
   if(!sameSnapshot(current,expected)){
     apply(current);setConfirmation(null);
     setError('Настройки изменились. Проверьте обновлённые разрешения и повторите сохранение.');
     return false;
   }
   return true;
 };
 const save=async(draft:Draft,expected:Snapshot)=>{
   let result:ServerState;
   try{
     result=await apiPatch<ServerState>(ENDPOINT,{...draft,expectedVersion:expected.version,
       expectedPublicProfileEnabled:expected.enabled,expectedRecordedAt:expected.recordedAt});
   }catch(e){
     if((e as {status?:number}|null)?.status!==409)throw e;
     if(!active.current)return;
     // A change can occur between the last GET and the transaction lock.
     // Refresh the actual state once; never retry the rejected write.
     try{
       const current=snapshot(participantId,await apiGet<ServerState>(ENDPOINT));
       if(!active.current)return;
       apply(current);setConfirmation(null);
       setError('Настройки изменились. Проверьте обновлённые разрешения и повторите сохранение.');
     }catch{
       if(active.current){setBaseline(null);setConfirmation(null);setError('Не удалось обновить настройки после конфликта. Обновите страницу.')}
     }
     return;
   }
   window.dispatchEvent(new Event('usd:participant-publication-changed'));
   if(!active.current)return;
   const next=snapshot(participantId,result);
   if(!next.confirmed||next.version!==expected.version)throw new Error('Разрешения требуют повторной проверки. Обновите страницу.');
   apply(next);setConfirmation(null);
   setNotice(next.pendingReview
     ? 'Условия сохранены. Публикация приостановлена до проверки организатором.'
     : next.enabled
     ? 'Разрешения сохранены. Публичный профиль открыт.'
     : Object.values(next.stored).some(Boolean)
     ? 'Разрешения сохранены. Публичный профиль скрыт.'
     : 'Разрешения отозваны. Публичный профиль скрыт.');
 };
 const requestSave=async(next:PublicationChoices,trigger:HTMLElement,revokeAll=false)=>{
   if(pending.current||confirmation||!baseline?.version)return;
   const draft=canonicalConsentDraft(baseline,next,restrictions,revokeAll);
   if(!draft){setError('Чтобы открыть профиль, сначала уберите дополнительные ограничения на распространение.');return}
   pending.current=true;setBusy(true);setError('');setNotice('');
   try{
     if(!await freshBaseline(baseline))return;
     if(baseline.enabled&&(!draft.choices.identity||draft.restrictions.trim())){
       setConfirmation({draft,trigger});return;
     }
     await save(draft,baseline);
   }catch(e){if(active.current)setError(e instanceof Error?e.message:'Не удалось сохранить разрешения')}
   finally{pending.current=false;if(active.current)setBusy(false)}
 };
 const confirmSave=async()=>{
   if(!confirmation||pending.current||!baseline?.version)return;
   pending.current=true;setBusy(true);setError('');setNotice('');
   try{
     if(!await freshBaseline(baseline))return;
     await save(confirmation.draft,baseline);
   }catch(e){if(active.current)setError(e instanceof Error?e.message:'Не удалось сохранить разрешения')}
   finally{pending.current=false;if(active.current)setBusy(false)}
 };
 const cancel=()=>{
   if(confirmation&&baseline){
     setChoices(old=>({...old,identity:baseline.enabled}));setRestrictions(baseline.restrictions);
     const trigger=confirmation.trigger;window.requestAnimationFrame(()=>trigger?.focus({preventScroll:true}));
   }
   setConfirmation(null);setError('');
 };
 const disabled=busy||!!confirmation||!baseline?.version;

 return <section className={"participant-section publication-preferences"+(confirmation?' is-confirming':'')} aria-labelledby="publication-consent-title">
   <div className="participant-section-head"><div>
     <span className="eyebrow">ПРИВАТНОСТЬ</span>
     <h2 id="publication-consent-title">Публичный профиль и публикации</h2>
     <p>Открытый профиль разрешается первым пунктом. Остальные разрешения определяют, какие дополнительные сведения и фотографии могут публиковаться. Официальный протокол соревнования регулируется отдельным согласием.</p>
   </div></div>
   {baseline&&<div className="member-profile-summary publication-status"><div><strong>Видимость профиля</strong><small>{baseline.enabled?'Другие участники могут увидеть публичный профиль.':'Другие участники не могут увидеть публичный профиль.'}</small></div><span role="status">{baseline.enabled?'Профиль открыт':'Профиль скрыт'}</span></div>}
   <p>Ознакомьтесь с <a href="/documents/photoProfileConsent" target="_blank" rel="noopener noreferrer">согласием на публикацию профиля и изображений</a>. Один пункт не означает согласие на остальные.</p>
   {!loaded ? <p role="status">Загружаем ваши разрешения…</p> : <>
     {!baseline?.version && <p role="alert">Организатор пока не утвердил юридическую редакцию. Публикация по этим разрешениям недоступна.</p>}
     {baseline?.version && !baseline.confirmed && <p>Разрешения ещё не подтверждены для текущей редакции документа. Ничего не выбрано заранее.</p>}
     <div className="consent-stack publication-options">
       {PUBLICATION_OPTIONS.map(item => <label className={"consent-option"+(item.key==='identity'?' publication-identity-option':'')} key={item.key}>
         <input type="checkbox" checked={choices[item.key]} disabled={disabled}
           onChange={e=>{setNotice('');setChoices(old=>({...old,[item.key]:e.target.checked}))}} />
         <span>{item.key==='identity'?'Публичный профиль: ФИО и публичный USD ID':item.label}</span>
       </label>)}
     </div>
     <label className="publication-conditions">Дополнительные запреты и условия распространения (необязательно)
       <textarea rows={3} maxLength={4000} value={restrictions} disabled={disabled}
         placeholder="Например: запрещаю использовать фотографии в социальных сетях"
         onChange={e=>{setRestrictions(e.target.value);setNotice('')}} />
     </label>
     {baseline?.pendingReview && <p role="status">Ваши дополнительные ограничения сохранены. Публикация данных и фотографий по этим разрешениям приостановлена до рассмотрения условий организатором.</p>}
     <p className="publication-note"><small>Если вы откажетесь от публикации, участие в соревнованиях и личный кабинет сохранятся. Исторические спортивные протоколы могут обрабатываться на самостоятельном законном основании.</small></p>
     {error&&!confirmation&&<div className="form-error" role="alert">{error}</div>}
     {notice&&<p role="status">{notice}</p>}
     <div className="participant-form-actions publication-actions">
       <button type="button" className="primary-button" disabled={disabled}
         onClick={event=>void requestSave(choices,event.currentTarget)}>{busy?'Сохраняем…':'Сохранить разрешения'}</button>
       <button type="button" className="secondary-button" disabled={disabled}
         onClick={event=>void requestSave(emptyChoices(),event.currentTarget,true)}>Отозвать все разрешения</button>
     </div>
     {confirmation&&<ActionConfirmation dark title="Скрыть профиль и публичную активность?" description="Другие участники больше не увидят ваш публичный профиль. Связанные студии, работы, комментарии, ответы, реакции и другие публикации, требующие открытого профиля, станут недоступны на сайте, но не удаляются." busy={busy} error={error} confirmLabel="Скрыть профиль" trigger={confirmation.trigger} onCancel={cancel} onConfirm={()=>void confirmSave()}><p>Официальные протоколы соревнований и личная история в кабинете сохранятся.</p></ActionConfirmation>}
   </>}
 </section>;
}
