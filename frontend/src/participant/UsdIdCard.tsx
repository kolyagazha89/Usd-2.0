import {useCallback,useEffect,useRef,useState} from 'react';
import {QRCodeSVG} from 'qrcode.react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {Copy,Download,QrCode,RotateCcw,ShieldCheck} from 'lucide-react';
import {apiGet,apiPost} from '../api';
import {isVenueLan} from '../venue-runtime';
import {useMarketStatus} from '../market/market-status';
import {useMarketPickupProof} from '../market/market-pickup-proof-client';
import {useCommercialPickupProof} from '../market/market-commercial-pickup-client';
import {makeCommercialPickupQr,makeMarketPickupQr} from '../market/market-pickup-proof-model';

type Card={token:string;path:string};
type Props={
 participantId?:string;defaultExpanded?:boolean;showWhenUnavailable?:boolean;allowPermanentDownload?:boolean;showRotation?:boolean;
};
function checkedCard(card:Card):Card{
 if(typeof card?.token!=='string'||!/^[a-f0-9]{48}$/.test(card.token)||card.path!=='/usd-id/'+card.token){
  throw new Error('Не удалось загрузить USD ID. Повторите попытку.');
 }
 return card;
}
/** A different sports account must not inherit the previous card or its pickup proof. */
export default function UsdIdCard(props:Props){
 return <IdentityCard key={props.participantId?'athlete:'+props.participantId:'viewer'} {...props}/>;
}
function IdentityCard({participantId,defaultExpanded=false,showWhenUnavailable=false,allowPermanentDownload=false,showRotation=true}:Props){
 const [card,setCard]=useState<Card|null>(null),[expanded,setExpanded]=useState(defaultExpanded);
 const [loading,setLoading]=useState(true),[rotating,setRotating]=useState(false);
 const [confirmRotate,setConfirmRotate]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const requestVersion=useRef(0),venueLan=isVenueLan();
 const market=useMarketStatus((expanded||!participantId)&&!venueLan);
 const freshMarket=!venueLan&&!market.failed&&!market.loading;
 const commercial=freshMarket&&market.data?.stockOperations===true&&market.data.sandbox!==true;
 const sandbox=freshMarket&&market.data?.enabled===true&&market.data.sandbox===true&&market.data.eventPickupProof===true;
 const pickupEnabled=commercial||sandbox;
 const sandboxPickup=useMarketPickupProof(expanded&&sandbox);
 const commercialPickup=useCommercialPickupProof(expanded&&commercial);
 const pickup=commercial?commercialPickup:sandboxPickup;
 const load=useCallback(async()=>{
  const version=++requestVersion.current;
  setLoading(true);setError('');setCard(null);
  try{
   const next=await apiGet<Card>('/participants/me/usd-id');
   if(version===requestVersion.current)setCard(checkedCard(next));
  }catch(e){if(version===requestVersion.current)setError(e instanceof Error?e.message:'Не удалось загрузить USD ID')}
  finally{if(version===requestVersion.current)setLoading(false)}
 },[]);
 useEffect(()=>{
  if(participantId&&!venueLan)void load();else setLoading(false);
  return()=>{++requestVersion.current};
 },[participantId,venueLan,load]);
 if(!participantId&&!pickupEnabled&&!showWhenUnavailable)return null;
 const url=!venueLan&&card?window.location.origin+card.path:'';
 // The standalone order proof is only a viewer's QR, never a placeholder for an athlete.
 const pickupVisible=!participantId||Boolean(url);
 const liveQr=pickupVisible&&pickup.proof?(commercial?makeCommercialPickupQr:makeMarketPickupQr)(pickup.proof.proof,url):null;
 const qr=liveQr??url;
 const showSportsHint=Boolean(participantId&&url&&!liveQr);
 const savePermanentQr=()=>{
  if(!url)return;
  setNotice('');
  // Render only the permanent locator into a detached element when saving.
  // Never serialize the visible SVG: it may be a live pickup proof.
  const detached=document.createElement('div'),root=createRoot(detached);
  try{
   flushSync(()=>root.render(<QRCodeSVG value={url} size={236} marginSize={4} level="M" title="Постоянный USD ID"/>));
   const svg=detached.querySelector('svg');
   if(!svg)throw new Error('Missing permanent QR');
   const file=new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml;charset=utf-8'});
   const objectUrl=URL.createObjectURL(file);
   const link=document.createElement('a');link.href=objectUrl;link.download='USD-ID.svg';
   document.body.appendChild(link);
   try{link.click()}finally{link.remove();window.setTimeout(()=>URL.revokeObjectURL(objectUrl),1500)}
   setNotice('Постоянный QR-код сохранён. Для получения заказа покажите свежий USD ID в кабинете.');
  }catch{setNotice('Не удалось сохранить QR-код. Попробуйте ещё раз или скопируйте ссылку.')}
  finally{root.unmount()}
 };
 const rotate=async()=>{
  if(!confirmRotate){setConfirmRotate(true);setNotice('');return}
  const version=++requestVersion.current;
  setRotating(true);setError('');
  try{
   const next=await apiPost<Card>('/participants/me/usd-id/rotate',{});
   if(version!==requestVersion.current)return;
   setCard(checkedCard(next));setNotice('USD ID перевыпущен. Старый QR больше не действует.');setConfirmRotate(false);
  }catch(e){if(version===requestVersion.current)setError(e instanceof Error?e.message:'Не удалось перевыпустить USD ID')}
  finally{if(version===requestVersion.current)setRotating(false)}
 };
 return <div className="member-usd-id" aria-label="Мой USD ID">
  <button className="member-usd-id-toggle" type="button" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}><QrCode size={18}/><span><strong>Мой USD ID</strong><small>{participantId?(pickupEnabled?'Для этапов и получения заказа':'Регистрация и инспекция'):'Для получения заказа'}</small></span><span aria-hidden="true">{expanded?'−':'+'}</span></button>
  {expanded&&<div className="member-usd-id-body">
   {qr&&<div className="member-usd-id-qr"><QRCodeSVG value={qr} size={192} marginSize={4} bgColor="#ffffff" fgColor="#15171b" level="M" role="img" aria-label={liveQr?'USD ID для получения заказа':'Постоянный USD ID'} title={liveQr?'USD ID для получения заказа':'Постоянный USD ID'}/></div>}
   {liveQr?<><p><ShieldCheck size={15}/> Покажите этот QR сотруднику выдачи{commercial?'':' на этапе'}.{url?' Судья принимает тот же QR.':''}</p>
    <p className="member-usd-id-note">QR для выдачи действует две минуты. Не пересылайте его.</p>
   </>:showSportsHint?<><p><ShieldCheck size={15}/> Покажите код судье при въезде. Судья выберет текущий этап и увидит вашу регистрацию.</p>
    <p className="member-usd-id-note">Код не подтверждает допуск и не содержит ваших контактов.</p>
   </>:null}
   {pickupVisible&&<>
   {commercial&&commercialPickup.options.length>1&&<label>Точка выдачи<select aria-label="Точка выдачи" value={commercialPickup.scopeKey} disabled={pickup.loading||pickup.cooldown} onChange={event=>commercialPickup.select(event.target.value)}><option value="" disabled>Выберите точку</option>{commercialPickup.options.map(item=><option key={item.key} value={item.key}>{item.label}</option>)}</select></label>}
   {pickup.loading&&!liveQr&&<p role="status">Проверяем заказы, готовые к выдаче…</p>}
   {pickup.expired&&<p role="status">Срок действия QR выдачи закончился. Обновите его перед получением.</p>}
   {pickup.cooldown&&<p role="status">{liveQr?'Этот QR ещё действует.':'QR пока не обновлён.'} Повторить можно через несколько секунд.</p>}
   {pickup.message&&<p role="alert">{pickup.message}</p>}
   {pickupEnabled&&(liveQr||!pickup.loading)&&(!commercial||commercialPickup.options.length<2||commercialPickup.scopeKey)&&<button type="button" className="secondary-button compact" disabled={pickup.loading||pickup.cooldown} onClick={()=>void pickup.refresh()}><RotateCcw size={15}/> {pickup.unavailable?'Проверить заказы':'Обновить QR для выдачи'}</button>}
   {!participantId&&pickup.unavailable&&<p>Пока нет готовых к выдаче заказов.</p>}
   </>}
   {!participantId&&!pickupEnabled&&showWhenUnavailable&&<p>{market.loading?'Подготавливаем USD ID…':'Выдача по USD ID сейчас недоступна.'}</p>}
   {participantId&&(venueLan?<p>На площадке покажите сохранённый USD ID или откройте офлайн-пропуск регистрации.</p>:loading&&!liveQr?<p role="status">Подготавливаем ваш USD ID…</p>:error?<div className="form-error" role="alert">{error}<button className="secondary-button compact" type="button" onClick={()=>void load()}>Повторить</button></div>:card?<>
    <button type="button" className="secondary-button compact" onClick={()=>{if(!navigator.clipboard?.writeText){setError('Копирование недоступно в этом браузере');return}void navigator.clipboard.writeText(url).then(()=>{setError('');setNotice('Ссылка скопирована')}).catch(()=>setError('Не удалось скопировать ссылку'))}}><Copy size={15}/>Скопировать ссылку</button>
    {allowPermanentDownload&&<button type="button" className="secondary-button compact" onClick={savePermanentQr}><Download size={15}/>Сохранить постоянный QR</button>}
    {showRotation&&<div className="member-usd-id-rotate">{confirmRotate&&<p>После перевыпуска все сохранённые и распечатанные старые QR перестанут работать.</p>}<button type="button" className="text-button" disabled={rotating} onClick={()=>void rotate()}><RotateCcw size={15}/>{rotating?'Перевыпускаем…':confirmRotate?'Подтвердить перевыпуск':'Перевыпустить USD ID'}</button>{confirmRotate&&<button type="button" className="text-button" onClick={()=>setConfirmRotate(false)}>Отмена</button>}</div>}
   </>:null)}
   {notice&&<p role="status" className="member-usd-id-notice">{notice}</p>}
  </div>}
 </div>;
}
