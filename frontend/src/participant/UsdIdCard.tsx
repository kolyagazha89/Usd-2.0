import {useEffect,useState} from 'react';
import {QRCodeSVG} from 'qrcode.react';
import {Copy,QrCode,RotateCcw,ShieldCheck} from 'lucide-react';
import {apiGet,apiPost} from '../api';
import {isVenueLan} from '../venue-runtime';
import {useMarketStatus} from '../market/market-status';
import {useMarketPickupProof} from '../market/market-pickup-proof-client';
import {makeMarketPickupQr} from '../market/market-pickup-proof-model';

type Card={token:string;path:string};
/** The public copy remains a profile locator; the live QR may include a private checkout proof. */
export default function UsdIdCard({participantId,defaultExpanded=false,showWhenUnavailable=false}:{participantId?:string;defaultExpanded?:boolean;showWhenUnavailable?:boolean}){
 const [card,setCard]=useState<Card|null>(null),[expanded,setExpanded]=useState(defaultExpanded);
 const [loading,setLoading]=useState(true),[rotating,setRotating]=useState(false);
 const [confirmRotate,setConfirmRotate]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const market=useMarketStatus((expanded||!participantId)&&!isVenueLan());
 const pickupEnabled=market.data?.enabled===true&&market.data.sandbox===true&&market.data.eventPickupProof===true&&!market.failed&&!market.loading;
 const pickup=useMarketPickupProof(expanded&&pickupEnabled);
 const load=()=>{setLoading(true);setError('');return apiGet<Card>('/participants/me/usd-id').then(setCard).catch(e=>setError(e instanceof Error?e.message:'Не удалось загрузить USD ID')).finally(()=>setLoading(false))};
 useEffect(()=>{if(participantId)void load();else setLoading(false)},[participantId]);
 if(!participantId&&!pickupEnabled&&!showWhenUnavailable)return null;
 const url=card?window.location.origin+card.path:'';
 const liveQr=pickup.proof?makeMarketPickupQr(pickup.proof.proof,url):null;
 const qr=liveQr??url;
 const showSportsHint=Boolean(participantId&&url&&!liveQr);
 const rotate=async()=>{
  if(!confirmRotate){setConfirmRotate(true);setNotice('');return}
  setRotating(true);setError('');
  try{setCard(await apiPost<Card>('/participants/me/usd-id/rotate',{}));setNotice('USD ID перевыпущен. Старый QR больше не действует.');setConfirmRotate(false)}
  catch(e){setError(e instanceof Error?e.message:'Не удалось перевыпустить USD ID')}
  finally{setRotating(false)}
 };
 return <div className="member-usd-id" aria-label="Мой USD ID">
  <button className="member-usd-id-toggle" type="button" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}><QrCode size={18}/><span><strong>Мой USD ID</strong><small>{participantId?(pickupEnabled?'Для этапов и получения заказа':'Один QR-код для всех этапов'):'Для получения заказа'}</small></span><span aria-hidden="true">{expanded?'−':'+'}</span></button>
  {expanded&&<div className="member-usd-id-body">
   {qr&&<div className="member-usd-id-qr"><QRCodeSVG value={qr} size={192} marginSize={4} bgColor="#ffffff" fgColor="#15171b" level="M" role="img" aria-label={liveQr?'USD ID для получения заказа':'Постоянный USD ID'} title={liveQr?'USD ID для получения заказа':'Постоянный USD ID'}/></div>}
   {liveQr?<><p><ShieldCheck size={15}/> Покажите этот QR сотруднику выдачи на этапе.{url?' Судья принимает тот же QR.':''}</p>
    <p className="member-usd-id-note">QR для выдачи действует две минуты. Не пересылайте его.</p>
   </>:showSportsHint?<><p><ShieldCheck size={15}/> Покажите код судье при въезде. Судья выберет текущий этап и увидит вашу регистрацию.</p>
    <p className="member-usd-id-note">Этот код не подтверждает допуск и не заменяет QR отдельной регистрации. Личные контакты в QR не записываются.</p>
   </>:null}
   {pickup.loading&&!liveQr&&<p role="status">Проверяем заказы, готовые к выдаче…</p>}
   {pickup.expired&&<p role="status">Срок действия QR выдачи закончился. Обновите его перед получением.</p>}
   {pickup.cooldown&&<p role="status">{liveQr?'Этот QR ещё действует.':'QR пока не обновлён.'} Повторить можно через несколько секунд.</p>}
   {pickup.message&&<p role="alert">{pickup.message}</p>}
   {pickupEnabled&&(liveQr||!pickup.loading)&&<button type="button" className="secondary-button compact" disabled={pickup.loading||pickup.cooldown} onClick={()=>void pickup.refresh()}><RotateCcw size={15}/> {pickup.unavailable?'Проверить заказы':'Обновить QR для выдачи'}</button>}
   {!participantId&&pickup.unavailable&&<p>Пока нет заказов, готовых к выдаче на этапе.</p>}
   {!participantId&&!pickupEnabled&&showWhenUnavailable&&<p>{market.loading?'Подготавливаем USD ID…':'Выдача по USD ID сейчас недоступна.'}</p>}
   {participantId&&(loading&&!liveQr?<p role="status">Подготавливаем ваш USD ID…</p>:error?<div className="form-error" role="alert">{error}<button className="secondary-button compact" type="button" onClick={()=>void load()}>Повторить</button></div>:card?<>
    <button type="button" className="secondary-button compact" onClick={()=>{if(!navigator.clipboard?.writeText){setError('Копирование недоступно в этом браузере');return}void navigator.clipboard.writeText(url).then(()=>{setError('');setNotice('Ссылка скопирована')}).catch(()=>setError('Не удалось скопировать ссылку'))}}><Copy size={15}/>Скопировать ссылку</button>
    <div className="member-usd-id-rotate">{confirmRotate&&<p>После перевыпуска все сохранённые и распечатанные старые QR перестанут работать.</p>}<button type="button" className="text-button" disabled={rotating} onClick={()=>void rotate()}><RotateCcw size={15}/>{rotating?'Перевыпускаем…':confirmRotate?'Подтвердить перевыпуск':'Перевыпустить USD ID'}</button>{confirmRotate&&<button type="button" className="text-button" onClick={()=>setConfirmRotate(false)}>Отмена</button>}</div>
   </>:null)}
   {notice&&<p role="status" className="member-usd-id-notice">{notice}</p>}
  </div>}
 </div>;
}
