import {useEffect,useRef,useState} from 'react';
import {apiGet,apiPostTestPostIssue} from '../api';
import {marketTime} from './market-model';
import {shipmentCandidate} from './market-operator-provider-model';
type Receipt={at:string;trackingNumber:string};
type View={test:true;orderId:string;version:number|null;documentId:string|null;available:boolean;handover:Receipt|null};
const object=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const tracking=(x:unknown):x is string=>typeof x==='string'&&/^\d{5,24}$/.test(x);
export function parseHandover(raw:unknown,id:string):View|null{
 if(!object(raw)||raw.test!==true||raw.orderId!==id||typeof raw.available!=='boolean'||
    raw.version!==null&&(!Number.isSafeInteger(raw.version)||Number(raw.version)<1)||
    raw.documentId!==null&&!shipmentCandidate(raw.documentId)||
    raw.handover!==null&&(!object(raw.handover)||typeof raw.handover.at!=='string'||!Number.isFinite(Date.parse(raw.handover.at))||!tracking(raw.handover.trackingNumber))||
    raw.available&&(!raw.version||!raw.documentId||raw.handover)||raw.handover&&(!raw.version||!raw.documentId))return null;
 return raw as View;
}
export function MarketCdekTestHandover({id,operatorId,documentId,revision,expectedTrack,expectedVersion,blocked,onChange}:{id:string;operatorId:string;documentId:string|null;revision:string|null;expectedTrack:string|null;expectedVersion:number|null;blocked:boolean;onChange:()=>void}){
 const path='/market/admin/sandbox/cdek/'+encodeURIComponent(id)+'/handover';
 const storageKey='usd-market-cdek-handover-v1:'+operatorId+':'+id;
 const [data,setData]=useState<View|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[code,setCode]=useState(''),[confirm,setConfirm]=useState(false);
 const latest=useRef({documentId,expectedTrack,expectedVersion,blocked});latest.current={documentId,expectedTrack,expectedVersion,blocked};
 const mounted=useRef(false),locked=useRef(false),uncertain=useRef(false),queued=useRef(false),notified=useRef(false);
 function bound(v:View|null){
  const b=latest.current;
  return !!v&&v.documentId===b.documentId&&v.version===b.expectedVersion&&(!v.handover||v.handover.trackingNumber===b.expectedTrack);
 }
 async function read(){
  const v=parseHandover(await apiGet<unknown>(path),id);
  if(!v||!bound(v))throw Error();
  return v;
 }
 function clearMarker(){try{localStorage.removeItem(storageKey)}catch{/* persistent hold remains safe */}uncertain.current=false;}
 function accept(v:View){
  if(!mounted.current)return;
  setData(v);
  if(v.handover){
   const changed=uncertain.current;clearMarker();
   if(changed&&!notified.current){notified.current=true;onChange();}
  }else if(uncertain.current)setError('Передача пока не подтверждена. Проверьте запись, не повторяйте передачу.');
 }
 async function refresh(){
  if(locked.current){queued.current=true;return;}
  locked.current=true;setBusy(true);setError('');
  try{accept(await read());}catch{if(mounted.current){setData(null);setError('Запись о передаче не удалось проверить.');}}
  finally{locked.current=false;if(mounted.current){setBusy(false);if(queued.current){queued.current=false;void refresh();}}}
 }
 async function send(){
  if(locked.current||uncertain.current||blocked||!data?.available||!data.version||!data.documentId||data.documentId!==documentId||!tracking(code)||code!==expectedTrack||!confirm)return;
  locked.current=true;setBusy(true);setError('');
  const chosen=data;
  let sent=false;
  try{
   const fresh=await read();
   if(!mounted.current)return;
   if(latest.current.blocked||code!==latest.current.expectedTrack||!fresh.available||fresh.version!==chosen.version||fresh.documentId!==chosen.documentId){accept(fresh);throw Error('Состояние изменилось. Проверьте отправление.');}
   try{
    if(localStorage.getItem(storageKey)!==null){uncertain.current=true;setError('Передача уже подтверждалась. Проверьте запись без повторной отправки.');return;}
    localStorage.setItem(storageKey,'attempted');
    if(localStorage.getItem(storageKey)!=='attempted')throw Error();
   }catch{setError('Не удалось сохранить состояние операции. Передача не отправлена.');return;}
   uncertain.current=true;sent=true;
   const result=parseHandover(await apiPostTestPostIssue<unknown>(path,{confirmed:true,version:fresh.version,documentId:fresh.documentId,trackingNumber:code,requestKey:crypto.randomUUID()}),id);
   if(!result?.handover||!bound(result)||result.handover.trackingNumber!==code||result.documentId!==fresh.documentId||result.version!==fresh.version)throw Error('Передача пока не подтверждена.');
   // The POST receipt is not a readback. Only a separate local GET of the same durable record clears the marker.
   const proof=await read();
   if(!proof.handover||proof.handover.trackingNumber!==code||proof.handover.at!==result.handover.at)throw Error('Передача пока не подтверждена.');
   accept(proof);
  }catch(e){
   if(!mounted.current)return;
   const detail=e as {status?:number;requestPath?:string;responseBody?:{statusCode?:number}};
   // A definite domain rejection is not an ambiguous transport failure. Read the actual state next.
   const definitive=sent&&detail.requestPath===path&&[400,404,409].includes(Number(detail.status))&&detail.responseBody?.statusCode===detail.status;
   setError(uncertain.current?'Ответ потерян. Проверьте запись без повторной передачи.':'Передача не подтверждена. Обновите состояние и проверьте трек, накладную и резерв.');
   if(sent)try{const current=await read();if(definitive&&!current.handover){clearMarker();setError("Передача не проведена. Проверьте отправление.");}accept(current);}catch{/* still uncertain; only manual read */}
  }finally{locked.current=false;if(mounted.current){setConfirm(false);setBusy(false);if(queued.current){queued.current=false;void refresh();}}}
 }
 useEffect(()=>{
  mounted.current=true;
  const loadMarker=()=>{try{uncertain.current=localStorage.getItem(storageKey)!==null;}catch{uncertain.current=true;}};
  loadMarker();void refresh();
  const changed=(e:StorageEvent)=>{if(e.key===storageKey){loadMarker();void refresh();}};
  window.addEventListener('storage',changed);
  return()=>{mounted.current=false;window.removeEventListener('storage',changed)};
 },[storageKey,documentId,revision,expectedTrack,expectedVersion,blocked]);
 return <section className="usd-market-cdek-handover" aria-label="Тестовая передача перевозчику">
  <h5>Передача перевозчику</h5>
  {data?.handover?<><p role="status"><strong>Передано перевозчику (тест)</strong></p><small>{marketTime(data.handover.at)} · {data.handover.trackingNumber}</small><p>Товар списан из складского остатка. Получение покупателем и возврат средств не подтверждены.</p></>:
   <>{data?.available&&!blocked&&!uncertain.current&&<><p>Проверьте содержимое посылок и укажите трек с готовой тестовой накладной. После передачи складской резерв станет отгрузкой.</p>
    <label>Трек с накладной<input inputMode="numeric" autoComplete="off" maxLength={24} value={code} disabled={busy} onChange={e=>{setCode(e.target.value.trim());setConfirm(false)}}/></label>
    <label className="usd-market-check"><input type="checkbox" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)}/> Подтверждаю передачу всех тестовых посылок перевозчику</label>
    {code&&code!==expectedTrack&&<small>Трек должен совпадать с номером связанного отправления.</small>}
    <button type="button" className="primary-button" disabled={busy||!confirm||!tracking(code)||code!==expectedTrack||data.documentId!==documentId} onClick={()=>void send()}>Отметить тестовую передачу</button>
   </>}
   {!busy&&data&&!data.available&&!uncertain.current&&<small>Требуется действительное отправление и готовая накладная.</small>}
   </>}
  {error&&<p role="alert">{error}</p>}
  {busy&&<small role="status">Проверяем передачу…</small>}
  {(error||!data)&&!busy&&<button type="button" className="secondary-button" onClick={()=>void refresh()}>Проверить передачу</button>}
 </section>;
}
