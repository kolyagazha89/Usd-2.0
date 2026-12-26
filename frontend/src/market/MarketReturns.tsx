import {MarketPostIssueIntent} from './MarketPostIssueIntent';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {apiPatch,apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {marketTime,price} from './market-model';

type State='REQUESTED'|'QUARANTINED'|'TEST_REFUNDED'|'REJECTED';
type PendingReturn={title:string;variant:string;payload:{lineId:string;quantity:number;reason:string;requestKey:string}};
type Action='RECEIVE'|'REJECT'|'RESTOCK'|'SCRAP';
type Line={id:string;title:string;variant:string;priceMinor:number;issuedQuantity:number};
type Case={dispositionAvailable?:boolean;financeReview?:'AVAILABLE'|'VERIFIED'|'MANUAL';financeVerifiedAt?:string|null;providerIntake?:boolean;intakeAvailable?:boolean;id:string;orderId:string;lineId:string;quantity:number;creditMinor:number;state:State;revision:number;
 reason:string;decisionReason:string|null;disposition:'RESTOCK'|'SCRAP'|null;createdAt:string;line:{title:string;variant:string}};
type Receipt={mode?:'SIMULATION'|'PROVIDER_INTAKE'|'BLOCKED';lines:Line[];sandboxReturns:(Case&{requestKey?:string})[];simulation:true};
const status={REQUESTED:'Заявка на возврат',QUARANTINED:'Принят в карантин',TEST_REFUNDED:'Тестовый возврат оформлен',REJECTED:'Отклонён'} as const;

export function MarketReturnRequest({orderId}:{orderId:string}){
 const path='/market/sandbox/orders/'+encodeURIComponent(orderId)+'/returns';
 const data=usePublicResource<Receipt>(path);
 const [selected,setSelected]=useState(''),[quantity,setQuantity]=useState(1),[reason,setReason]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [pending,setPending]=useState<PendingReturn|null>(null);
 const posting=useRef(false);
 const cases=data.data?.sandboxReturns??[];
 const physical=data.data?.mode==='PROVIDER_INTAKE';
 const blocked=data.data?.mode==='BLOCKED';
 // A receipt in this account's order history is enough; never retransmit in an effect.
 useEffect(()=>{
  if(!pending)return;
  const {requestKey,lineId,quantity,reason}=pending.payload;
  const confirmed=data.data?.sandboxReturns.some(row=>row.requestKey===requestKey&&row.lineId===lineId&&row.quantity===quantity&&row.reason===reason);
  if(!confirmed)return;
  setPending(null);setError('');setReason('');setQuantity(1);setNotice('Заявка на тестовый возврат отправлена.');
 },[pending,data.data]);
 const available=(data.data?.lines??[]).map(line=>({...line,left:line.issuedQuantity-
  cases.filter(row=>row.lineId===line.id&&row.state!=='REJECTED').reduce((n,row)=>n+row.quantity,0)})).filter(line=>line.left>0);
 const line=available.find(row=>row.id===selected)??available[0];
 function change(){setError('');setNotice('')}
 async function post(intent:PendingReturn){
  if(posting.current)return;
  posting.current=true;setBusy(true);setError('');setNotice('');
  try{
   const result=await apiPost<Case>(path,intent.payload);
   if(!result?.id||result.lineId!==intent.payload.lineId||result.quantity!==intent.payload.quantity)throw Error('Нет подтверждения заявки.');
   setPending(null);setNotice('Заявка на тестовый возврат отправлена.');setReason('');setQuantity(1);data.retry();
  }catch(e){
   const code=(e as {status?:number}|null)?.status;
   if([400,403,404,409,422].includes(code??0)){
    setPending(null);setError(e instanceof Error?e.message:'Склад не принял заявку.');setReason('');setQuantity(1);
   }else{
    setPending(intent);setError('Не получили подтверждение. Проверьте эту заявку, прежде чем оформлять другую.');
   }
   data.retry();
  }finally{posting.current=false;setBusy(false)}
 }
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(blocked||pending||!line||busy||data.loading||data.failed||!reason.trim()||!Number.isInteger(quantity)||quantity<1||quantity>line.left)return;
  await post({title:line.title,variant:line.variant,payload:{lineId:line.id,quantity,reason:reason.trim(),requestKey:crypto.randomUUID()}});
 }
 return <section className="u-panel usd-market-card usd-market-returns" aria-label="Тестовые возвраты заказа">
  <h3>Возврат выданных товаров</h3>{data.data&&<p>{physical?'Выберите только те товары, которые возвращаете. Склад примет их на проверку. Эта заявка не возвращает деньги через ЮKassa.':blocked?'Для этого тестового заказа приём новой заявки недоступен. Деньги и остатки не менялись.':'Это тестовый возврат выданного товара без движения денег.'}</p>}
  {data.loading&&!data.data&&<p role="status">Загружаем возвраты…</p>}
  {data.failed&&<p role="alert">Возвраты недоступны. <button className="u-btn u-quiet" onClick={data.retry}>Повторить</button></p>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  {cases.length>0&&<ul className="usd-market-return-list">{cases.map(row=><li key={row.id}><strong>{row.line.title} · {row.line.variant} · {row.quantity} шт.</strong>
    <p>{status[row.state]} · {price(row.creditMinor)} за товары</p>{row.providerIntake&&row.state==='QUARANTINED'&&<small>Товар принят на проверку. Статус возврата денег проверяется отдельно.</small>}{row.decisionReason&&<p>{row.decisionReason}</p>}</li>)}</ul>}
  {pending&&<div className="usd-market-form">
   <strong>{pending.title} · {pending.variant} · {pending.payload.quantity} шт.</strong>
   <button type="button" className="u-btn u-quiet" disabled={busy||data.loading} onClick={()=>void post(pending)}>Проверить отправленную заявку</button>
  </div>}
  {line&&!blocked&&!pending&&<form className="usd-market-form" aria-label="Заявка на тестовый возврат" onSubmit={event=>void submit(event)}>
   <label>Товар<select value={line.id} disabled={busy} onChange={event=>{setSelected(event.target.value);setQuantity(1);change()}}>
    {available.map(row=><option value={row.id} key={row.id}>{row.title} · {row.variant} · до {row.left} шт.</option>)}
   </select></label>
   <label>Количество<input type="number" value={quantity} min={1} max={line.left} step={1} disabled={busy} onChange={event=>{setQuantity(Number(event.target.value));change()}}/></label>
   <label>Причина<input maxLength={300} value={reason} onChange={event=>{setReason(event.target.value);change()}} disabled={busy}/></label>
   <p>Стоимость возвращаемых товаров: {price(Math.max(0,quantity)*line.priceMinor)}</p>
   <button className="u-btn u-quiet" type="submit" disabled={busy||data.loading||data.failed||!reason.trim()||!Number.isInteger(quantity)||quantity<1||quantity>line.left}>{physical?'Подать заявку на возврат':'Запросить тестовый возврат'}</button>
  </form>}
  {data.data&&!line&&!cases.length&&<p>Пока нет выданных позиций, доступных для возврата.</p>}
 </section>;
}

export function MarketReturnDesk({onStockChange,orderId,operatorId}:{orderId?:string;operatorId:string;onStockChange:()=>void}){
 const endpoint='/market/admin/sandbox/returns';
 const [filter,setFilter]=useState<State>('REQUESTED'),[page,setPage]=useState(0),[choice,setChoice]=useState<{id:string;action:Action}|null>(null),[reason,setReason]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const resource=usePublicResource<{items:Case[];hasMore:boolean}>(endpoint+(orderId?'?orderId='+encodeURIComponent(orderId):'?state='+filter)+'&page='+page);
 const cases=resource.data?.items.filter(row=>!orderId||row.orderId===orderId);
 const [financeTarget,setFinanceTarget]=useState<string|null>(null),[intentBusy,setIntentBusy]=useState(false);
 const operatorBusy=busy||intentBusy;
 const canInspect=(row:Case)=>row.providerIntake===true&&row.state==='QUARANTINED'&&Number.isSafeInteger(row.creditMinor)&&row.creditMinor>=100&&Number.isSafeInteger(row.quantity)&&row.quantity>0&&row.financeReview!==undefined&&row.financeReview!=='MANUAL';
 const options=(row:Case):[Action,string][]=>row.providerIntake&&!row.intakeAvailable?[]:row.state==='REQUESTED'?[['RECEIVE','Принять в карантин'],['REJECT','Отклонить']]:
  row.state==='QUARANTINED'&&(!row.providerIntake||row.dispositionAvailable===true&&row.financeReview==='VERIFIED')?[['RESTOCK','Годен: вернуть на склад'],['SCRAP','Брак: списать']]:[];
 const needReason=choice?.action==='REJECT'||choice?.action==='SCRAP';
 async function checkFinance(row:Case){
  if(operatorBusy||resource.loading||resource.failed||!row.financeReview||row.financeReview==='MANUAL')return;
  setBusy(true);setError('');setNotice('');
  try{
   const proof=await apiPost<{state:string;quantity:number;creditMinor:number}>(endpoint+'/'+encodeURIComponent(row.id)+'/finance/reconcile',{});
   if(proof.state!=='VERIFIED'||proof.quantity!==row.quantity||proof.creditMinor!==row.creditMinor)throw Error('Нет подтверждения финансовой сверки.');
   setNotice('Тестовый возврат и чеки подтверждены. Товар остаётся в карантине.');resource.retry();
  }catch(e){setError(e instanceof Error?e.message:'Сверка недоступна. Новый возврат не создавался.');}
  finally{setBusy(false)}
 }
 async function apply(event:FormEvent<HTMLFormElement>,row:Case){
  event.preventDefault();
  if(!choice||choice.id!==row.id||operatorBusy||resource.loading||resource.failed||!options(row).some(([action])=>action===choice.action)||needReason&&!reason.trim())return;
  setBusy(true);setError('');setNotice('');
  try{
   const next=await apiPatch<Case>(endpoint+'/'+encodeURIComponent(row.id),{action:choice.action,revision:row.revision,...(reason.trim()?{reason:reason.trim()}:{})});
   setNotice(status[next.state]+'.');setChoice(null);setReason('');resource.retry();onStockChange();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось завершить операцию.');resource.retry()}
  finally{setBusy(false)}
 }
 return <section aria-label="Возвраты магазина" className="usd-market-returns">
  <h2>Тестовые возвраты</h2><p>Заявки по выданным товарам. Приём в карантин не увеличивает доступный остаток и не возвращает деньги.</p>
  {!orderId&&<label>Статус возврата<select value={filter} disabled={operatorBusy} onChange={event=>{setFilter(event.target.value as State);setPage(0);setFinanceTarget(null);setChoice(null);setReason('');setNotice('');setError('')}}>
   {(Object.entries(status) as [State,string][]).map(([id,label])=><option key={id} value={id}>{label}</option>)}
  </select></label>}
  {resource.loading&&!resource.data&&<p role="status">Загружаем заявки…</p>}
  {resource.failed&&<p role="alert">Не удалось загрузить заявки. <button className="secondary-button" onClick={resource.retry}>Повторить</button></p>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  {cases?.length===0&&<p>{orderId?'По этому заказу нет возвратов.':'В этом статусе возвратов нет.'}</p>}
  {cases?.map(row=><article key={row.id} className="panel usd-market-return-card">
   {orderId&&<strong>{status[row.state]}</strong>}
   <h3>{row.line.title} · {row.line.variant}</h3>
   <p>{row.quantity} шт. · {price(row.creditMinor)} за товары · заказ №{row.orderId.slice(0,8)}</p>
   <p>{marketTime(row.createdAt)} · {row.reason}</p>
   {row.providerIntake&&row.state!=='REJECTED'&&<p>{row.state==='TEST_REFUNDED'?(row.disposition==='RESTOCK'?'Товар возвращён в доступный остаток.':'Товар списан. Доступный остаток не менялся.'):row.dispositionAvailable===true&&row.financeReview==='VERIFIED'?'Тестовый возврат денег подтверждён. Осмотрите товар и выберите решение.':row.state==='QUARANTINED'&&row.financeReview==='VERIFIED'?('На карантине. Последняя успешная сверка возврата и чеков'+(row.financeVerifiedAt?': '+marketTime(row.financeVerifiedAt):'')+'.'):row.state==='QUARANTINED'?'На карантине. Проверьте возврат денег отдельно. До финансовой сверки товар нельзя списать или выставить в продажу.':row.intakeAvailable?'Тестовая оплата ЮKassa. При приёме товар поступит только в карантин.':'Приём временно заблокирован: проверьте статус тестового платежа и доступность складского приёма.'}</p>}
   {row.financeReview==='MANUAL'&&<p>Одинаковые выдачи. Чеки нужно сверить вручную: ЮKassa не возвращает номер операции выдачи USD.</p>}
   {row.decisionReason&&<p>Решение: {row.decisionReason}</p>}
   <div className="garage-journal-actions">{row.financeReview&&row.financeReview!=='MANUAL'&&<button type="button" className="secondary-button" disabled={operatorBusy||resource.loading||resource.failed}
     onClick={()=>void checkFinance(row)}>{row.financeReview==='VERIFIED'?'Повторить сверку':'Сверить возврат и чеки'}</button>}{canInspect(row)&&<button type="button" className="secondary-button" aria-expanded={financeTarget===row.id} disabled={operatorBusy||resource.loading||resource.failed} onClick={()=>setFinanceTarget(value=>value===row.id?null:row.id)}>{financeTarget===row.id?'Скрыть подробности':'Финансовые подробности'}</button>}{options(row).map(([action,label])=><button type="button" className="secondary-button" key={action}
     disabled={operatorBusy||resource.loading||resource.failed} onClick={()=>{setChoice({id:row.id,action});setReason('')}}>{label}</button>)}</div>
   {financeTarget===row.id&&canInspect(row)&&<MarketPostIssueIntent key={row.id} operatorId={operatorId} target={{kind:'PARTIAL_REFUND',id:row.id,expectedTotalMinor:row.creditMinor,quantity:row.quantity}} showUnavailable onBusyChange={setIntentBusy} disabled={busy||resource.loading||resource.failed} onChange={()=>{resource.retry();onStockChange()}}/>}
   {choice?.id===row.id&&options(row).some(([action])=>action===choice.action)&&<form className="usd-market-admin-form" onSubmit={event=>void apply(event,row)}>
    {needReason&&<label>Причина решения<input value={reason} onChange={event=>setReason(event.target.value)} maxLength={240} required disabled={operatorBusy}/></label>}
    <button className="primary-button" type="submit" disabled={operatorBusy||resource.loading||resource.failed||needReason&&!reason.trim()}>Подтвердить: {options(row).find(([action])=>action===choice.action)?.[1]}</button>
    <button className="secondary-button" type="button" disabled={operatorBusy} onClick={()=>setChoice(null)}>Отмена</button>
   </form>}
  </article>)}
  {(page>0||resource.data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы возвратов">
   <button className="secondary-button" disabled={!page||operatorBusy} onClick={()=>{setFinanceTarget(null);setPage(value=>value-1)}}>Назад</button>
   <button className="secondary-button" disabled={!resource.data?.hasMore||operatorBusy} onClick={()=>{setFinanceTarget(null);setPage(value=>value+1)}}>Дальше</button>
  </nav>}
 </section>;
}
