import {registrationDirectionLabel} from './registration-classes';
import EntryFeeSummary from './EntryFeeSummary';
import {useEffect,useId,useRef,useState} from 'react';
import {QRCodeSVG} from 'qrcode.react';
import UsdIdCard from './UsdIdCard';
import {registrationInspectionQrUrl,registrationNumbers,titleName,type RegistrationPassData} from './registration-pass-utils';
import './registration-success.css';


function OfflineRegistrationPass({registration,onBack}:{registration:RegistrationPassData;onBack:()=>void}){
 const svgId=useId().replace(/:/g,'');
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{heading.current?.focus()},[]);
 const [notice,setNotice]=useState(''),[qrCopyFallback,setQrCopyFallback]=useState(false);
 const saveQr=()=>{const svg=document.getElementById(svgId);if(!(svg instanceof SVGSVGElement)){setNotice('QR-код пока не готов');return}
  const source=new XMLSerializer().serializeToString(svg);const file=new Blob([source],{type:'image/svg+xml;charset=utf-8'});
  const url=URL.createObjectURL(file);const a=document.createElement('a');a.href=url;a.download='USD-pass-'+String(registration.participantNumber||registration.id.slice(0,8))+'.svg';document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);setNotice('QR-код сохранён');
 };
 // The old LAN scanner accepts the relative route on its own origin.
 const qr=registrationInspectionQrUrl('',registration);
 const copyQr=async()=>{
  try{await navigator.clipboard.writeText(qr);setQrCopyFallback(false);setNotice('QR-ссылка скопирована')}
  catch{setQrCopyFallback(true);setNotice('Не удалось автоматически скопировать ссылку. Выделите её ниже и скопируйте вручную.')}
 };
 return <aside className="usd-pass-access usd-pass-qr-card">
    <h2 ref={heading} tabIndex={-1}>Офлайн-пропуск</h2>
    <div className="usd-pass-qr-frame"><QRCodeSVG id={svgId} value={qr} size={236} level="M" marginSize={4} title="QR-код пропуска USD для инспекции" role="img" aria-label="QR-код пропуска USD для инспекции"/></div>
    <p>Покажите этот код судье, если площадка работает без интернета.</p>
    <div className="usd-pass-buttons">
     <button type="button" className="primary-button" onClick={saveQr}>Сохранить QR-код</button>
     <button type="button" className="secondary-button" onClick={()=>void copyQr()}>Скопировать QR-ссылку</button>
     <button type="button" className="secondary-button" onClick={onBack}>Вернуться к моему USD ID</button>
    </div>
    {notice&&<p className="usd-pass-notice" role="status">{notice}</p>}
    {qrCopyFallback&&<label className="usd-pass-qr-link-fallback">QR-ссылка для инспекции
     <input aria-label="QR-ссылка для инспекции" type="text" readOnly value={qr} onFocus={e=>e.currentTarget.select()} onClick={e=>e.currentTarget.select()}/>
    </label>}
   </aside>;
}

function RegistrationSuccess({registration,go,participantId,offlineRequested}:{
 registration:RegistrationPassData;go:(path:string)=>void;participantId:string;
 offlineRequested:boolean;
}){
 const showOffline=offlineRequested;
 const returning=useRef(showOffline),identity=useRef<HTMLElement>(null);
 useEffect(()=>{
  if(returning.current&&!showOffline)identity.current?.focus();
  returning.current=showOffline;
 },[showOffline]);
 const passPath='/participant/registration-success?registrationId='+encodeURIComponent(registration.id);
 const numbers=registrationNumbers(registration);
 const stage=registration.stage||{id:registration.stageId||'',name:'',date:'',city:'',venue:'',address:''};
 const inspection=registration.stageInspection??registration.inspection;
 const currentStatus=registration.status==='CANCELLED'?'Отменена':inspection?.status==='PASSED'?'Активна · инспекция пройдена':inspection?.status==='FAILED'?'Активна · инспекция не пройдена':'Заявка подана · ожидает инспекции';
 return <section className="usd-registration-success" aria-labelledby="usd-pass-title">
  <div className="usd-pass-hero"><span className="usd-pass-check" aria-hidden="true">✓</span><div>
   <span className="usd-pass-kicker">USD · ПРОПУСК УЧАСТНИКА</span><h1 id="usd-pass-title">Регистрация успешно сохранена</h1>
   <p>{showOffline?'Ваши стартовые номера и классы сохранены. Скачайте запасной пропуск до поездки.':'Покажите «Мой USD ID» при въезде. Стартовые номера и классы сохранены.'}</p>
  </div></div>
  <div className="usd-pass-layout">
   {showOffline?<OfflineRegistrationPass key={registration.id} registration={registration} onBack={()=>go(passPath)}/>:
    <aside className="usd-pass-access" ref={identity} tabIndex={-1} aria-label="Пропуск на этап">
     <UsdIdCard key={participantId} participantId={participantId} allowPermanentDownload showRotation={false} defaultExpanded/>
     <div className="usd-pass-buttons">
      <button type="button" className="secondary-button" onClick={()=>go(passPath+'&pass=offline')}>Офлайн-пропуск</button>
      <button type="button" className="secondary-button" onClick={()=>go('/participant?tab=registrations')}>Перейти к моим регистрациям</button>
     </div>
    </aside>}
   <article className="usd-pass-card">
    <header><span>УЧАСТНИК</span><h2>{titleName(registration)}</h2><p>{[registration.car?.brand,registration.car?.model,registration.car?.registrationNumber].filter(Boolean).join(' · ')}</p></header>
    <dl>
     <div><dt>Этап</dt><dd>{stage.name||'Этап USD'}</dd></div>
     <div><dt>Дата</dt><dd>{stage.date?new Date(stage.date).toLocaleDateString('ru-RU',{year:'numeric',month:'long',day:'numeric'}):'Уточняется'}</dd></div>
     <div><dt>Место</dt><dd>{[stage.city,stage.venue,stage.address].filter(Boolean).join(' · ')||'Уточняется'}</dd></div>
     <div><dt>Статус</dt><dd>{currentStatus}</dd></div>
    </dl>
    <EntryFeeSummary fee={registration.entryFee}/>
    <h3>Стартовые номера и классы</h3>
    <div className="usd-pass-number-grid">{numbers.map(number=><section key={number} className="usd-pass-number">
     <strong>№ {String(number).padStart(3,'0')}</strong>
     <ul>{(registration.classes||[]).filter(item=>item.number?.number===number||registration.numbers?.find(n=>n.number===number)?.id===item.numberId).map(item=><li key={item.id}>{[registrationDirectionLabel(item,''),item.class?.name].filter(Boolean).join(' · ')}</li>)}</ul>
    </section>)}</div>
   </article>
  </div>
  {showOffline&&<small className="usd-pass-disclaimer">Офлайн-пропуск только открывает заявку у судьи. Он не подтверждает допуск и не действует для получения заказов.</small>}
 </section>;
}
export default RegistrationSuccess;
