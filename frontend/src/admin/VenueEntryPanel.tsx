import {useCallback,useEffect,useRef,useState,type ReactNode} from 'react';
import {apiGet,apiPost} from '../api';
import MarketEventPickupDesk from '../market/MarketEventPickupDesk';
import MarketCommercialPickupDesk from '../market/MarketCommercialPickupDesk';
import type {PickupContext} from '../market/market-pickup-proof-model';
import type {VenueEntryCode} from './venue-entry-code';
import './venue-entry-panel.css';

type Row={id:string;stageId:string;participantNumber?:number;car?:{brand?:string;model?:string}};
export type VisitIdentity={id:string;firstName?:string;lastName?:string;middleName?:string};
type Profile=VisitIdentity&{registrations:Row[]};
export type AdditionalCarVisit={identity:VisitIdentity;carIds:readonly string[]};
type Availability={key:string;state:'ready'|'error'|'blocked';carIds:string[];notice?:string};
// Never render the response message or identifiers in the visit summary.
// Older servers expose text rather than a code for two of these decisions.
function blockedRegistrationNotice(body:unknown):string{
 const decision=(body&&typeof body==='object'?body:{}) as {code?:unknown;message?:unknown};
 if(decision.code==='PREVIOUS_CONFIGURATION_REQUIRED')return 'Для новой регистрации участнику нужно заполнить конфигурацию с прошлого этапа.';
 if(decision.message==='На этом этапе нельзя оформить регистрацию')return 'Регистрация на этот этап закрыта.';
 if(decision.message==='Участник не допущен к этапу по результатам общей инспекции')return 'Дополнительная регистрация недоступна: общая инспекция не пройдена.';
 return 'Дополнительная регистрация на этом этапе недоступна.';
}
type Section='home'|'register'|'inspect'|'pickup';
type OrderState='checking'|'ready'|'none'|'error';
export type VenueVisit={id:number;code:VenueEntryCode};
export function VenueEntryPanel({visit,scope,scopeBlocked,onConsume,onClose,onScan,onRecheck,commercialOperatorId,canRegister,canReadGarage,renderRegistration,renderInspection}:{
 visit:VenueVisit;scope:PickupContext;scopeBlocked:boolean;onConsume:(id:number)=>void;onClose:()=>void;onScan:()=>void;onRecheck:()=>void;
 commercialOperatorId?:string;canRegister:boolean;canReadGarage:boolean;renderRegistration:(participantId:string|undefined,done:(id:string)=>void,back:()=>void,additional?:AdditionalCarVisit)=>ReactNode;
 renderInspection:(id:string,back:()=>void)=>ReactNode;
}){
 const [view,setView]=useState<Section>((commercialOperatorId?visit.code.commercialProof:visit.code.proof)&&!visit.code.sportsToken?'pickup':'home'),[profile,setProfile]=useState<Profile|null>(null),[detail,setDetail]=useState('');
 const sports=visit.code.sportsToken;
 const [sportsLoading,setSportsLoading]=useState(Boolean(sports)),[sportsFailed,setSportsFailed]=useState(false),[reload,retry]=useState(0);
 const [hadProof]=useState(Boolean(commercialOperatorId?visit.code.commercialProof:visit.code.proof));
 const [createdRegistration,setCreatedRegistration]=useState('');
 const [availability,setAvailability]=useState<Availability|null>(null),[availabilityAttempt,checkAgain]=useState(0);
 const [additional,setAdditional]=useState<AdditionalCarVisit>();
 const [orders,setOrders]=useState<{state:OrderState;count:number}>({state:hadProof?'checking':'none',count:0});
 const [locked,setLocked]=useState(false),lockRef=useRef(false);
 const onBusyChange=useCallback((value:boolean)=>{lockRef.current=value;setLocked(value)},[]);
 const onEntryState=useCallback((state:OrderState,count=0)=>setOrders(prev=>prev.state===state&&prev.count===count?prev:{state,count}),[]);
 useEffect(()=>{
  if(!sports)return;let active=true;
  setSportsLoading(true);setSportsFailed(false);
  apiGet<Profile>('/inspections/usd-id/'+encodeURIComponent(sports)+'?stageId='+encodeURIComponent(scope.stageId)).then(p=>{
   if(!active)return;
   if(!p?.id||!Array.isArray(p.registrations)){setSportsFailed(true);return}
   setProfile({...p,registrations:p.registrations.filter(r=>r?.id&&r.stageId===scope.stageId)});
  },()=>{if(active)setSportsFailed(true)}).finally(()=>{if(active)setSportsLoading(false)});
  return()=>{active=false};
 },[sports,scope.stageId,reload]);
 const name=profile&&[profile.lastName,profile.firstName,profile.middleName].filter(Boolean).join(' ');
 const rows=profile?.registrations??[],readingSport=view==='inspect'&&detail!=='',editingSport=readingSport||(view==='register'&&canRegister&&(!additional||canReadGarage));
 useEffect(()=>{if(view==='register'&&(!canRegister||(additional&&!canReadGarage))){setAdditional(undefined);setView('home')}},[canRegister,canReadGarage,additional,view]);
 // The sports lookup is intentionally paginated. Only the server can decide
 // whether a different car is eligible; absence in the visible list is not proof.
 const identityId=profile?.id;
 const canCheckCars=canRegister&&canReadGarage&&!sportsLoading&&!sportsFailed&&Boolean(identityId)&&rows.length>0&&
  (!createdRegistration||rows.some(row=>row.id===createdRegistration));
 const availabilityKey=canCheckCars?JSON.stringify([visit.id,scope.stageId,identityId,reload,availabilityAttempt]):'';
 useEffect(()=>{
  if(!availabilityKey||!identityId)return;
  let active=true;
  const fail=()=>{if(active)setAvailability({key:availabilityKey,state:'error',carIds:[]})};
  apiPost<{carIds:unknown}>('/registrations/on-site/available-cars',{stageId:scope.stageId,participantId:identityId}).then(result=>{
   if(!active)return;
   if(!Array.isArray(result?.carIds)||!result.carIds.every(id=>typeof id==='string'&&id.trim()!=='')){fail();return}
   setAvailability({key:availabilityKey,state:'ready',carIds:[...new Set<string>(result.carIds)]});
  },error=>{
   // A closed stage or revoked role is not a transient request the operator
   // should keep retrying. Never retain a previously valid list on any failure.
   if(error?.status===409){if(active)setAvailability({key:availabilityKey,state:'blocked',carIds:[],notice:blockedRegistrationNotice(error.responseBody)});return}
   if([400,401,403,404].includes(error?.status)){if(active)setAvailability({key:availabilityKey,state:'ready',carIds:[]});return}
   fail();
  });
  return()=>{active=false};
 },[availabilityKey,identityId,scope.stageId]);
 const available=availabilityKey&&availability?.key===availabilityKey?availability:null;
 const back=()=>{setDetail('');if(view==='register'&&additional)checkAgain(n=>n+1);setAdditional(undefined);setView('home')};
 const choose=(next:Section)=>{if(lockRef.current)return;setView(next);if(next==='inspect'&&rows.length===1)setDetail(rows[0].id)};
 const sportsSummary=sportsLoading?'Ищем регистрацию…':sportsFailed?'Не удалось проверить регистрацию.':rows.length===1?'Регистрация № '+(rows[0].participantNumber??'—'):rows.length?'Регистраций на этапе: '+rows.length:createdRegistration?'Регистрация создана. Обновляем сведения.':sports?'Регистрации на этапе нет.':'Для выдачи регистрация на соревнование не нужна.';
 const pickupSummary=!hadProof?'Для выдачи нужен действующий QR с экрана «Мой USD ID».':orders.state==='checking'?'Проверяем готовые заказы…':orders.state==='ready'?'Готово к выдаче: '+orders.count:orders.state==='none'?'Нет готового заказа по этому QR на этой точке.':'Не удалось проверить выдачу.';
 const scan=visit.code.proof?{id:visit.id,proof:visit.code.proof,...(sports?{sportsToken:sports}:{})}:undefined;
 const commercialScan=visit.code.commercialProof?{id:visit.id,proof:visit.code.commercialProof,...(sports?{sportsToken:sports}:{})}:undefined;
 return <section className="venue-entry" aria-label="Приём на этапе">
  {!editingSport&&<><header className="venue-entry-heading"><div><p>{scope.stageName} · {scope.warehouseName}</p><h2>{name||(!sports?'Получение заказа':'Приём на этапе')}</h2></div>
    <button type="button" className="secondary-button" disabled={locked} onClick={onClose}>Следующий посетитель</button></header>
   <div className="venue-entry-summary" aria-live="polite"><p>{sportsSummary}</p><p>{pickupSummary}</p></div>
   {sportsFailed&&<button type="button" className="secondary-button" onClick={()=>retry(v=>v+1)}>Проверить регистрацию снова</button>}
   {available?.state==='blocked'&&<p role="status">{available.notice}</p>}
   {available?.state==='error'&&<p role="status">Не удалось проверить другие автомобили. <button className="secondary-button" type="button" disabled={locked} onClick={()=>checkAgain(n=>n+1)}>Повторить поиск автомобилей</button></p>}
   <nav aria-label="Действия на этапе" className="venue-entry-nav">
    {canRegister&&profile&&!rows.length&&!createdRegistration&&!sportsLoading&&!sportsFailed&&<button type="button" disabled={locked} onClick={()=>choose('register')}>Регистрация на месте</button>}
    {available?.state==='ready'&&available.carIds.length>0&&profile&&<button type="button" disabled={locked} onClick={()=>{
     if(lockRef.current)return;
     const {id,firstName,lastName,middleName}=profile;
     setAdditional({identity:{id,firstName,lastName,middleName},carIds:available.carIds});setView('register');
    }}>Зарегистрировать другой автомобиль</button>}
    {rows.length>0&&<button type="button" disabled={locked} aria-pressed={view==='inspect'} onClick={()=>choose('inspect')}>Инспекция</button>}
    <button type="button" disabled={locked} aria-pressed={view==='pickup'} onClick={()=>choose('pickup')}>Выдача заказа</button>
   </nav></>}
  {view==='register'&&canRegister&&(!additional||canReadGarage)&&renderRegistration(profile?.id,id=>{setAdditional(undefined);setCreatedRegistration(id);setSportsLoading(true);retry(v=>v+1);setDetail(id);setView('inspect')},back,additional)}
  {view==='inspect'&&(detail?renderInspection(detail,back):<div><h3>Выберите автомобиль</h3>{rows.map(row=><button type="button" key={row.id} className="secondary-button" onClick={()=>setDetail(row.id)}>№ {row.participantNumber} · {[row.car?.brand,row.car?.model].filter(Boolean).join(' ')||'Автомобиль'}</button>)}</div>)}
  <div hidden={view!=='pickup'} className="venue-entry-pickup">
   {commercialOperatorId?<MarketCommercialPickupDesk embedded operatorId={commercialOperatorId} scope={scope} blocked={scopeBlocked} entryScan={commercialScan}
    onConsumed={onConsume} onBusyChange={onBusyChange} onEntryState={onEntryState}/>:<MarketEventPickupDesk embedded context={scope} blocked={scopeBlocked} denied={false} onScopeError={onRecheck} onIssued={()=>{}}
    entryScan={scan} onEntryScanConsumed={onConsume} onBusyChange={onBusyChange} onEntryState={onEntryState}/>}
   {!locked&&orders.state!=='ready'&&<button type="button" className="secondary-button" onClick={onScan}>Сканировать новый USD ID</button>}
  </div>
 </section>;
}
