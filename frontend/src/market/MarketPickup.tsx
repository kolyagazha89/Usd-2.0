import {useEffect,useState,type FormEvent,type ChangeEvent} from 'react';
import {QRCodeSVG} from 'qrcode.react';
import {apiGet,apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {marketTime} from './market-model';
import {marketIssueNeedsReadback} from './market-issue-recovery';
import MarketEventPickupDesk,{eventPickupDeskPath,pickupScope,useEventPickupContext} from './MarketEventPickupDesk';
import {MarketSportLink} from './MarketSportLink';
import type {PickupContext} from './market-pickup-proof-model';
import './market-event-pickup.css';

const pinPattern=/^\d{10}$/;
const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const orderQr=(id:string,pin:string)=>'USD-MARKET/1/'+id+'/'+pin;
export function parseMarketPickup(value:string){
 const [prefix,version,id,pin,...rest]=value.trim().split('/');
 if(prefix==='USD-MARKET'&&version==='1'&&uuidPattern.test(id)&&pinPattern.test(pin)&&!rest.length)return {id,pin};
 return null;
}
type Proof={eligible:boolean;issuedAt:string|null;partial?:boolean;offlineCustody?:boolean;readyAt?:string|null;eventPickupProof?:boolean};
type Preview=Proof&{location:string;method:'PICKUP'|'EVENT';items:{id:string;title:string;variant:string;quantity:number;issuedQuantity?:number}[]};
type Code={pin:string;expiresAt:string;simulation:true};

function MarketLocalCode({id,refresh}:{id:string;refresh:()=>void}){
 const [code,setCode]=useState<{qr:string;expiresAt:string}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function show(){
  if(busy)return;
  setBusy(true);setError('');setCode(null);
  try{setCode(await apiGet('/market/sandbox/orders/'+encodeURIComponent(id)+'/offline-claim'))}
  catch(e){setError(e instanceof Error?e.message:'Локальный код пока недоступен.')}
  finally{setBusy(false)}
 }
 return <section className="u-panel usd-market-card" aria-label="Локальный тестовый QR">
  <h3>Локальный QR тестового заказа</h3>
  <p>Заказ закреплён за терминалом этапа. Покажите отдельный QR на этой точке. Обычный USD ID и онлайн-PIN не подойдут.</p>
  {code&&<div className="usd-market-pickup-qr">
   <QRCodeSVG value={code.qr} size={176} level="M" marginSize={4} role="img" aria-label="Локальный QR-код тестового заказа"/>
   <p>Действует до {marketTime(code.expiresAt)}. Не публикуйте его.</p>
  </div>}
  {error&&<p role="alert">{error}</p>}
  <div className="u-actions"><button className="u-btn u-quiet" type="button" disabled={busy} onClick={()=>void show()}>Показать локальный QR</button>
   <button className="u-btn u-quiet" type="button" onClick={()=>{setCode(null);refresh()}}>Обновить статус</button></div>
 </section>;
}

export function MarketPickupCode({id,eventPilot=false}:{id:string;eventPilot?:boolean}){
 const path='/market/sandbox/orders/'+encodeURIComponent(id)+'/issue';
 const status=usePublicResource<Proof>(path),[code,setCode]=useState<Code|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function show(){
  if(busy)return;
  setBusy(true);setError('');setCode(null);
  try{setCode(await apiPost<Code>(path+'-code',{}))}
  catch(e){setError(e instanceof Error?e.message:'Код не готов.');status.retry()}
  finally{setBusy(false)}
 }
 if(status.loading&&!status.data)return <p role="status">Проверяем тестовую выдачу…</p>;
 if(status.failed&&!status.data)return <p role="alert">Статус выдачи недоступен. <button className="u-btn u-quiet" onClick={status.retry}>Повторить</button></p>;
 if(status.data?.issuedAt)return <section className="u-panel usd-market-card"><h3>Тестовый заказ выдан</h3><p>{marketTime(status.data.issuedAt)} · Реальный товар не выдавался.</p></section>;
 if(status.data?.offlineCustody)return <MarketLocalCode id={id} refresh={status.retry}/>;
 if(!status.data?.eligible)return null;
 if(status.data.eventPickupProof===true)return <section className="u-panel usd-market-card" aria-label="Получение заказа на этапе">
  <h3>{status.data.readyAt?'Заказ готов к выдаче':'Готовим заказ на этапе'}</h3>
  <p>{status.data.readyAt?'Откройте «Мой USD ID» у сотрудника выдачи.':'Когда товары соберут, код появится в «Мой USD ID».'}</p>
  {status.data.readyAt?<MarketSportLink to="/participant/usd-id" className="u-btn u-quiet">Открыть мой USD ID</MarketSportLink>:
   <button type="button" className="u-btn u-quiet" onClick={status.retry}>Обновить статус</button>}
 </section>;
 if(eventPilot&&typeof status.data.eventPickupProof!=='boolean')return <p role="status">Не удалось проверить способ выдачи. <button className="u-btn u-quiet" onClick={status.retry}>Повторить</button></p>;
 return <section className="u-panel usd-market-card" aria-label="Код тестовой выдачи">
  <h3>Код тестовой выдачи</h3>{status.data.partial&&<p role="status">Часть заказа выдана. Для оставшихся позиций нужен новый код.</p>}<p>Это код конкретного заказа, а не USD ID. Покажите его сотруднику магазина, не публикуйте.</p>
  {code&&<div className="usd-market-pickup-qr">
   <QRCodeSVG value={orderQr(id,code.pin)} size={176} level="M" marginSize={3} role="img" aria-label="Одноразовый QR-код тестового заказа"/>
   <div><p>PIN: <strong>{code.pin}</strong></p><p>Действует до {marketTime(code.expiresAt)}.</p>
    <details><summary>Номер заказа для ручного ввода</summary><code>{id}</code></details>
   </div>
  </div>}
  {error&&<p role="alert">{error}</p>}
  <div className="u-actions"><button className="u-btn u-quiet" type="button" disabled={busy} onClick={()=>void show()}>{code?'Выпустить новый код':'Показать QR и PIN'}</button>
   <button className="u-btn u-quiet" type="button" onClick={()=>{setCode(null);status.retry()}}>Обновить статус</button></div>
 </section>;
}

type DeskProps={onIssued:()=>void;operator?:boolean;initialOrder?:string;eventProof?:boolean};
function MarketLegacyPickupDesk({onIssued,operator=false,initialOrder='',eventProof=false,context,onReady}:{onIssued:()=>void;operator?:boolean;initialOrder?:string;eventProof?:boolean;context?:PickupContext;onReady?:()=>void}){
 const [id,setId]=useState(uuidPattern.test(initialOrder)?initialOrder:''),[pin,setPin]=useState(''),[preview,setPreview]=useState<Preview|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [selected,setSelected]=useState<Record<string,number>>({});
 const [needsReadback,setNeedsReadback]=useState(false);
 const proofOnly=preview?.eventPickupProof===true;
 const capabilityUnknown=eventProof&&preview?.method==='EVENT'&&!preview.offlineCustody&&typeof preview.eventPickupProof!=='boolean';
 const remaining=preview?.items.filter(row=>(row.issuedQuantity??0)<row.quantity)??[];
 const choosingPart=remaining.some(row=>selected[row.id]!==undefined&&selected[row.id]!==row.quantity-(row.issuedQuantity??0));
 const chosen=remaining.flatMap(row=>{const quantity=selected[row.id]??row.quantity-(row.issuedQuantity??0);return quantity>0?[{lineId:row.id,quantity}]:[]});
 const endpoint=(key:string)=>(operator?'/market/sandbox/desk/':'/market/admin/sandbox/issue/')+encodeURIComponent(key);
 const formStyle=operator?'u-panel usd-market-desk-form':'usd-market-admin-form';
 useEffect(()=>{
  if(!uuidPattern.test(initialOrder))return;
  let active=true;
  const path=(operator?'/market/sandbox/desk/':'/market/admin/sandbox/issue/')+encodeURIComponent(initialOrder);
  setBusy(true);
  apiGet<Preview>(path).then(value=>{if(active)setPreview(value)},()=>{
   if(active)setError('Не удалось загрузить тестовый заказ. Нажмите «Найти тестовый заказ».');
  }).finally(()=>{if(active)setBusy(false)});
  return()=>{active=false};
 },[initialOrder,operator]);
 function change(value:string){
  const pair=parseMarketPickup(value);
  if(needsReadback)return;
  setPreview(null);setError('');setNotice('');setSelected({});
  setId(pair?.id??value);
  setPin(pair?.pin??'');
 }
 async function scanPhoto(event:ChangeEvent<HTMLInputElement>){
  const file=event.target.files?.[0];event.target.value='';
  if(!file||busy)return;
  setBusy(true);setError('');
  try{
   if(file.size>15*1024*1024)throw new Error('Для распознавания выберите изображение до 15 МБ.');
   const src=URL.createObjectURL(file),img=new Image();
   try{
    img.src=src;await img.decode();
    const scale=Math.min(1,1280/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    if(!ctx)throw new Error('Распознавание фото недоступно.');
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    const {default:read}=await import('jsqr');
    const data=read(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height);
    if(!data||!parseMarketPickup(data.data))throw new Error('На фото не найден QR заказа USD Market. Введите номер и PIN вручную.');
    change(data.data);
   }finally{URL.revokeObjectURL(src)}
  }catch(e){setError(e instanceof Error?e.message:'Не удалось прочитать QR заказа.')}
  finally{setBusy(false)}
 }
 async function find(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(busy||!uuidPattern.test(id.trim()))return;
  setBusy(true);setError('');setNotice('');setSelected({});setPreview(null);
  try{
   const fresh=await apiGet<Preview>(endpoint(id.trim()));setPreview(fresh);
   if(needsReadback){setNeedsReadback(false);setPin('');setNotice('Сверили заказ. Ориентируйтесь на подтверждённое количество.');}
  }
  catch(e){setError(e instanceof Error?e.message:'Тестовый заказ не найден.')}
  finally{setBusy(false)}
 }
 async function redeem(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(proofOnly||capabilityUnknown||busy||needsReadback||!preview?.eligible||preview.issuedAt||!pinPattern.test(pin)||!chosen.length)return;
  setBusy(true);setError('');
  try{
   const result=await apiPost<{issuedAt:string|null;partial?:boolean}>(endpoint(id.trim()),{pin,confirmed:true,...(choosingPart?{items:chosen}:{})});
   const items=preview.items.map(row=>({...row,issuedQuantity:Math.min(row.quantity,(row.issuedQuantity??0)+(chosen.find(line=>line.lineId===row.id)?.quantity??0))}));
   setPreview({...preview,items,issuedAt:result.issuedAt,partial:result.partial});setPin('');setSelected({});onIssued();
   if(result.partial)setNotice('Часть тестового заказа выдана. Запросите новый PIN для остатка.');
  }catch(e){
   if(!marketIssueNeedsReadback(e)){setError(e instanceof Error?e.message:'Не удалось подтвердить выдачу.');return}
   // Never repeat the write after an unconfirmed response. Read canonical
   // quantities before allowing the operator to attempt another handoff.
   try{
    const fresh=await apiGet<Preview>(endpoint(id.trim()));
    const advanced=Boolean(fresh.issuedAt)||fresh.items.some(row=>(row.issuedQuantity??0)>(preview.items.find(old=>old.id===row.id)?.issuedQuantity??0));
    setPreview(fresh);setSelected({});setNeedsReadback(false);
    if(advanced){setPin('');onIssued();setNotice('Ответ прервался, но сервер подтвердил выдачу. Ориентируйтесь на количество ниже.');}
    else setError(e instanceof Error&&'status' in e&&e.status===409?e.message:'Сверили заказ: подтверждения выдачи нет. Можно попробовать ещё раз.');
   }catch{
    setNeedsReadback(true);setPin('');setError('Не удалось сверить выдачу. Не выдавайте товар повторно. Нажмите «Сверить заказ», когда связь вернётся.');
   }
  }finally{setBusy(false)}
 }
 async function ready(){
  if(!proofOnly||!context||!preview?.eligible||busy||needsReadback||preview.issuedAt||preview.readyAt)return;
  setBusy(true);setError('');setNotice('');
  try{
   const next=await apiPost<{readyAt:string;simulation:true}>(eventPickupDeskPath+'/orders/'+encodeURIComponent(id.trim())+'/ready',{...pickupScope(context),confirmed:true});
   setPreview({...preview,readyAt:next.readyAt});setNotice('Заказ готов. Теперь покупатель может показать «Мой USD ID».');onReady?.();
  }catch{setError('Не удалось отметить готовность. Проверьте точку и состояние заказа.')}
  finally{setBusy(false)}
 }
 return <section aria-label="Тестовая выдача">
  <h2>{eventProof?'Подготовка заказа и самовывоз':'Тестовая выдача'}</h2><p>{eventProof?'Введите номер заказа для подготовки на этапе или обычного самовывоза.':'Магазин не меняет допуск и результаты этапа. USD ID не подтверждает выдачу.'}</p>
  <form className={formStyle} onSubmit={event=>void find(event)}>
   <label>Номер или QR заказа<input value={id} disabled={busy||needsReadback} onChange={event=>change(event.target.value)} maxLength={70} autoComplete="off" autoCapitalize="none" spellCheck={false}/></label>
   <label>{eventProof?'Фото прежнего QR заказа':'Фото QR заказа'}<input type="file" accept="image/*" capture="environment" disabled={busy||needsReadback} onChange={event=>void scanPhoto(event)}/></label>
   <button className={operator?"u-btn u-quiet":"secondary-button"} type="submit" disabled={busy||!uuidPattern.test(id.trim())}>{needsReadback?'Сверить заказ':'Найти тестовый заказ'}</button>
  </form>
  {error&&<p role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {preview&&<div className="usd-market-admin-card"><h3>{preview.method==='EVENT'?'Выдача на этапе':'Самовывоз'} · {preview.location}</h3>
   <ul>{preview.items.map((item,i)=><li key={item.id??i}>{item.title} · {item.variant} · выдано {item.issuedQuantity??0} из {item.quantity}</li>)}</ul>
   {preview.issuedAt?<p role="status">Тестовый заказ уже выдан · {marketTime(preview.issuedAt)}</p>:capabilityUnknown?<p role="status">Не удалось проверить способ выдачи. Повторите поиск заказа.</p>:proofOnly?<div>
    {preview.readyAt?<p role="status">Заказ собран. Отсканируйте USD ID покупателя на этой точке.</p>:context&&preview.eligible?<button type="button" className="primary-button" disabled={busy||needsReadback} onClick={()=>void ready()}>Отметить: заказ собран</button>:<p>Готовность можно отметить только в своей активной точке выдачи.</p>}
   </div>:<form className={formStyle} onSubmit={event=>void redeem(event)}>
    {remaining.map((row,index)=>row.id&&<label key={row.id}>К выдаче: {row.title} · {row.variant} ({index+1})<input type="number" min={0} step={1}
     max={row.quantity-(row.issuedQuantity??0)} value={selected[row.id]??row.quantity-(row.issuedQuantity??0)} disabled={busy}
     onChange={event=>setSelected(prev=>({...prev,[row.id]:Math.max(0,Math.min(row.quantity-(row.issuedQuantity??0),Math.floor(Number(event.target.value)||0)))}))}/>
    </label>)}
    <label>PIN заказа<input value={pin} onChange={event=>setPin(event.target.value.replace(/\D/g,'').slice(0,10))} inputMode="numeric" autoComplete="off" disabled={busy}/></label>
    <button className={operator?"u-btn u-primary":"primary-button"} type="submit" disabled={busy||needsReadback||!preview.eligible||!pinPattern.test(pin)||!chosen.length}>Подтвердить тестовую выдачу</button>
   </form>}
  </div>}
 </section>;
}

export function MarketPickupDesk({onIssued,operator=false,initialOrder='',eventProof=false}:DeskProps){
 const desk=useEventPickupContext(eventProof);
 if(!eventProof)return <MarketLegacyPickupDesk onIssued={onIssued} operator={operator} initialOrder={initialOrder}/>;
 // Hide write actions during a context recheck; permissions and settings may have changed.
 const context=desk.data,blocked=desk.loading||desk.failed;
 return <>
  {desk.loading&&<p role="status">Проверяем точку выдачи…</p>}
  {desk.failed&&<p role="status">{desk.denied?'Онлайн-выдача по USD ID недоступна на вашей точке.':'Не удалось проверить точку. Выдача приостановлена.'} <button type="button" className="secondary-button" onClick={desk.retry}>Проверить снова</button></p>}
  {context&&<MarketEventPickupDesk key={context.stageId+':'+context.warehouseId} context={context} onIssued={onIssued} onScopeError={desk.retry} blocked={blocked} denied={desk.denied}/>}
  <details open={initialOrder?true:undefined} className="usd-market-pickup-prepare"><summary>Подготовка заказа и обычный самовывоз</summary>
   <MarketLegacyPickupDesk onIssued={onIssued} operator={operator} initialOrder={initialOrder} eventProof context={blocked||desk.denied?undefined:context}/>
  </details>
 </>;
}
