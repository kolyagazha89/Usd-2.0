import {useEffect,useState} from 'react';
import {apiGet,apiPost,listData} from '../api';
import {AdminRouteLink} from './AdminEntityLink';
import './car-merge.css';

type Car={id:string;participantId:string;brand:string;model:string;registrationNumber?:string|null;isActive:boolean;participant?:{firstName?:string;lastName?:string;middleName?:string;team?:string}};
type Request={id:string;sourceId:string;targetId:string;sourceLabel:string;targetLabel:string;createdAt:string;participantId:string;participant?:Car['participant']|null};
type ClosableGrant={id:string;stageId:string;stageLabel:string;expiresAt:string};
type Preview={closableVenueGrants?:ClosableGrant[];source:{id:string;label:string};target:{id:string;label:string}|null;counts:Record<string,number>;conflicts:string[];fingerprint:string};
const labels:Record<string,string>={archivedEmptyImports:'Пустые импортные конфигурации (в архив)',registrations:'Регистрации',results:'Результаты',classes:'Классы',numbers:'Стартовые номера',inspections:'Инспекции',configurations:'Конфигурации',configurationVersions:'Исторические версии конфигураций',records:'Рекорды',journal:'Бортжурналы',projectSteps:'Этапы проекта',calculations:'Расчёты',followers:'Подписки',media:'Загрузки фото',photo:'Фото карточки'};
const personName=(p:Car['participant']|null|undefined)=>[p?.lastName,p?.firstName,p?.middleName].filter(Boolean).join(' ');
const ownerName=(car:Car)=>personName(car.participant)||'Участник без имени';
const historicalLabel='Автомобиль из исторического импорта';
const cleanVehicleLabel=(value:string)=>/^не указано(?:[\s·]+не указано)?$/iu.test(value.trim())?historicalLabel:value;
const vehicleName=(car:Car)=>{const name=[car.brand,car.model].filter(v=>v&&v.trim().toLowerCase()!=='не указано').join(' · ')||historicalLabel;return [name,car.registrationNumber].filter(Boolean).join(' · ')};
const carLabel=(car:Car)=>[vehicleName(car),ownerName(car),!car.isActive?'скрыт':null].filter(Boolean).join(' · ');
const normalize=(value:string)=>value.toLocaleLowerCase('ru-RU').replace(/ё/g,'е').trim();

export default function CarMergePage({path,go,PageFrame}:{path:string;go:(path:string)=>void;PageFrame:React.ComponentType<any>}){
  const params=new URLSearchParams(path.split('?')[1]??'');
  const [cars,setCars]=useState<Car[]>([]),[requests,setRequests]=useState<Request[]>([]);
  const [sourceId,setSourceId]=useState(params.get('sourceId')??''),[targetId,setTargetId]=useState('');
  const [requestId,setRequestId]=useState(''),[mode,setMode]=useState<'merge'|'delete'>('merge');
  const [search,setSearch]=useState(''),[preview,setPreview]=useState<Preview|null>(null),[confirmation,setConfirmation]=useState('');
  const [grantToClose,setGrantToClose]=useState(''),[grantConfirmation,setGrantConfirmation]=useState(''),[noLocalData,setNoLocalData]=useState(false);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const load=async()=>{
    setLoading(true);setError('');
    try{
      const [active,hidden,pending]=await Promise.all([apiGet('/cars?visibility=active'),apiGet('/cars?visibility=hidden'),apiGet<Request[]>('/admin/car-merges/requests')]);
      setCars([...listData<Car>(active),...listData<Car>(hidden)]);setRequests(pending);
    }catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить автомобили и заявки')}
    finally{setLoading(false)}
  };
  useEffect(()=>{void load()},[]);
  const resetGrant=()=>{setGrantToClose('');setGrantConfirmation('');setNoLocalData(false)};
  const resetPreview=()=>{setPreview(null);setConfirmation('');setError('');setNotice('');resetGrant()};
  const source=cars.find(c=>c.id===sourceId);
  const target=cars.find(c=>c.id===targetId);
  const selectedRequest=requests.find(r=>r.id===requestId);
  const requestOwner=(r:Request)=>personName(r.participant)||personName(cars.find(c=>c.participantId===r.participantId)?.participant)||'Имя участника недоступно';
  const resetSelection=()=>{resetPreview();setRequestId('');setSourceId('');setTargetId('');setSearch('')};
  const targetOptions=cars.filter(c=>c.id!==sourceId&&c.isActive&&c.participantId===source?.participantId);
  const query=normalize(search);
  const words=query.split(/\s+/).filter(Boolean);
  const matchingCars=cars.filter(c=>words.every(word=>normalize([carLabel(c),c.participant?.team].filter(Boolean).join(' ')).includes(word)));
  const profiles=new Map<string,Car[]>();
  if(query)for(const car of matchingCars){const group=profiles.get(car.participantId);if(group)group.push(car);else profiles.set(car.participantId,[car]);}
  const sources=cars.filter(c=>c.id===sourceId||matchingCars.includes(c));
  const chooseSource=(id:string)=>{resetPreview();setSourceId(id);setTargetId('')};
  const changeSearch=(value:string)=>{setSearch(value);if(value!==search)chooseSource('')};
  const selectRequest=(r:Request)=>{resetPreview();setMode('merge');setSourceId(r.sourceId);setTargetId(r.targetId);setRequestId(r.id);setSearch('')};
  const payload={sourceId,targetId:mode==='merge'?targetId:null,requestId:requestId||null};
  const check=async()=>{
    if(busy||!sourceId||(mode==='merge'&&!targetId))return;
    setBusy(true);resetPreview();
    try{setPreview(await apiPost<Preview>('/admin/car-merges/preview',payload))}
    catch(e){setError(e instanceof Error?e.message:'Не удалось проверить связанные данные')}
    finally{setBusy(false)}
  };
  const closeGrant=async()=>{
    if(busy||!preview||!grantToClose||grantConfirmation!=='ЗАКРЫТЬ'||!noLocalData)return;
    setBusy(true);setError('');setNotice('');
    try{
      setPreview(await apiPost<Preview>('/admin/car-merges/close-unused-venue-grant',{...payload,grantId:grantToClose,fingerprint:preview.fingerprint,confirmation:grantConfirmation,noLocalDataConfirmed:noLocalData}));
      resetGrant();setConfirmation('');setNotice('Неиспользованный допуск закрыт. Спортивные данные не изменены.');
    }catch(e){setError(e instanceof Error?e.message:'Не удалось закрыть допуск');setPreview(null);resetGrant()}
    finally{setBusy(false)}
  };
  const expected=mode==='merge'?'ПЕРЕНЕСТИ':'УДАЛИТЬ';
  const commit=async()=>{
    if(busy||!preview||preview.conflicts.length||confirmation!==expected)return;
    setBusy(true);setError('');
    try{
      await apiPost('/admin/car-merges/commit',{...payload,fingerprint:preview.fingerprint,confirmation});
      const target=preview.target;
      setPreview(null);setConfirmation('');setSourceId('');setTargetId('');setRequestId('');
      setNotice(target?'История перенесена. Исходная карточка удалена из базы.':'Пустая карточка удалена из базы.');
      window.dispatchEvent(new Event('usd:admin-inbox-changed'));
      await load();
    }catch(e){setError(e instanceof Error?e.message:'Операция отменена');setPreview(null);setConfirmation('')}
    finally{setBusy(false)}
  };
  const reject=async(r:Request)=>{
    if(busy||!window.confirm('Отклонить заявку на объединение? Автомобили и история не изменятся.'))return;
    setBusy(true);setError('');
    try{
      await apiPost('/admin/car-merges/requests/'+encodeURIComponent(r.id)+'/reject',{});
      if(requestId===r.id){setRequestId('');setSourceId('');setTargetId('');resetPreview()}
      setNotice('Заявка отклонена. Автомобили не изменены.');
      window.dispatchEvent(new Event('usd:admin-inbox-changed'));await load();
    }catch(e){setError(e instanceof Error?e.message:'Не удалось отклонить заявку')}
    finally{setBusy(false)}
  };
  return <PageFrame title="Объединение автомобилей" subtitle="Перенос истории одной машины в другую и удаление пустых карточек" action={<button type="button" className="secondary-button compact" disabled={busy} onClick={()=>go('/admin/cars')}>К автомобилям</button>}>
    <section className="panel usd-admin-car-merge">
      <div className="usd-admin-car-merge-head"><h2>На проверке · {requests.length}</h2><button type="button" className="secondary-button compact" disabled={busy||loading} onClick={()=>void load()}>Обновить</button></div>
      {loading&&<p role="status">Загрузка заявок…</p>}
      {!loading&&!requests.length&&<p>Нет заявок на объединение.</p>}
      {requests.map(r=><article className="usd-admin-car-merge-row" key={r.id}>
        <div><strong><AdminRouteLink to={'/admin/participants?view='+encodeURIComponent(r.participantId)}>{requestOwner(r)}</AdminRouteLink></strong><p>{cleanVehicleLabel(r.sourceLabel)} → {cleanVehicleLabel(r.targetLabel)}</p><small>{new Date(r.createdAt).toLocaleString('ru-RU')}</small></div>
        <div className="usd-admin-car-merge-row-actions"><button type="button" className="primary-button compact" disabled={busy} onClick={()=>selectRequest(r)}>Проверить</button>
        <button type="button" className="secondary-button compact" disabled={busy} onClick={()=>void reject(r)}>Отклонить</button></div>
      </article>)}
    </section>
    <section className="panel usd-admin-car-merge">
      <h2>{requestId?'Проверка заявки':'Операция администратора'}</h2>
      {!requestId&&<div className="toolbar" role="group" aria-label="Операция">
        <button type="button" className="secondary-button compact" aria-pressed={mode==='merge'} disabled={busy} onClick={()=>{resetPreview();setMode('merge');setRequestId('');setTargetId('')}}>Объединить карточки</button>
        <button type="button" className="secondary-button compact" aria-pressed={mode==='delete'} disabled={busy} onClick={()=>{resetPreview();setMode('delete');setRequestId('');setTargetId('')}}>Удалить пустую карточку</button>
      </div>}
      {error&&<p role="alert" className="form-error">{error}</p>}
      {notice&&<p role="status">{notice}</p>}
      {requestId?<div className="usd-admin-car-merge-request-summary">
        <div><small>Участник</small><strong>{selectedRequest?requestOwner(selectedRequest):'Заявка недоступна'}</strong>
          {selectedRequest&&<AdminRouteLink to={'/admin/participants?view='+encodeURIComponent(selectedRequest.participantId)}>Открыть профиль участника</AdminRouteLink>}</div>
        <div><small>Откуда перенести историю</small><strong>{source?vehicleName(source):cleanVehicleLabel(selectedRequest?.sourceLabel??'Карточка недоступна')}</strong><small>{source?(source.isActive?'Активен':'Скрыт'):'Карточка недоступна'} · исходная карточка удаляется</small>
          {source&&<AdminRouteLink to={'/admin/cars?carId='+encodeURIComponent(source.id)+'&visibility='+(source.isActive?'active':'hidden')}>Открыть автомобиль</AdminRouteLink>}</div>
        <div><small>Какой автомобиль оставить</small><strong>{target?vehicleName(target):cleanVehicleLabel(selectedRequest?.targetLabel??'Карточка недоступна')}</strong><small>{target?(target.isActive?'Активен':'Скрыт'):'Карточка недоступна'} · получит историю</small>
          {target&&<AdminRouteLink to={'/admin/cars?carId='+encodeURIComponent(target.id)+'&visibility='+(target.isActive?'active':'hidden')}>Открыть автомобиль</AdminRouteLink>}</div>
        <button type="button" className="secondary-button compact" disabled={busy} onClick={resetSelection}>Вернуться к ручному выбору</button>
      </div>:<div className="usd-admin-car-merge-fields">
        {!requestId&&<div className="usd-admin-car-merge-search">
          <label>Поиск участника или автомобиля<input type="search" value={search} disabled={busy||loading} onChange={e=>changeSearch(e.target.value)} placeholder="ФИО, марка, модель, госномер"/></label>
          {query&&<div className="usd-admin-car-merge-search-results" aria-label="Найденные участники">
            <p role="status">{loading?'Поиск…':profiles.size?'Найдено участников: '+profiles.size+' · автомобилей: '+matchingCars.length:'Ничего не найдено'}</p>
            {!loading&&Array.from(profiles.entries()).slice(0,12).map(([id,group])=><article key={id} className="usd-admin-car-merge-profile">
              <strong>{ownerName(group[0])}</strong>
              {group[0].participant?.team&&<small>{group[0].participant.team}</small>}
              <div>{group.map(car=><button type="button" className="usd-admin-car-merge-car-choice" key={car.id} aria-pressed={sourceId===car.id} disabled={busy} onClick={()=>chooseSource(car.id)}>
                <span>{vehicleName(car)}</span><small>{car.isActive?'Активен':'Скрыт'}{sourceId===car.id?' · Выбран':''}</small>
              </button>)}</div>
            </article>)}
            {profiles.size>12&&<small>Показаны первые 12 участников. Уточните запрос или выберите автомобиль в списке ниже.</small>}
          </div>}
        </div>}
        <label>{mode==='merge'?'Откуда перенести историю':'Какую карточку удалить'}<select value={sourceId} disabled={busy||loading||!!requestId} onChange={e=>chooseSource(e.target.value)}>
          <option value="">Выберите автомобиль</option>{sources.map(c=><option key={c.id} value={c.id}>{carLabel(c)}</option>)}{sourceId&&!source&&<option value={sourceId}>Карточка недоступна</option>}
        </select></label>
        {mode==='merge'&&<label>Какой автомобиль оставить<select value={targetId} disabled={busy||loading||!sourceId||!!requestId} onChange={e=>{resetPreview();setTargetId(e.target.value)}}>
          <option value="">Выберите действующий автомобиль</option>{targetOptions.map(c=><option key={c.id} value={c.id}>{carLabel(c)}</option>)}{targetId&&!targetOptions.some(c=>c.id===targetId)&&<option value={targetId}>Карточка недоступна</option>}
        </select></label>}
      </div>}
      <p>Результаты, номера, классы и исторические версии конфигураций сохраняются. Пустые импортные конфигурации скрываются из активного гаража, а их исторические ссылки остаются. Фото действующей карточки сохраняется; старое фото используется только если у действующей его нет. Система переносит связи, проверяет остаток данных и только после этого удаляет исходную карточку.</p>
      <button type="button" className="primary-button" disabled={busy||loading||!sourceId||(mode==='merge'&&!targetId)||Boolean(requestId&&(!selectedRequest||!source||!target))} onClick={()=>void check()}>{busy?'Проверяем…':'Проверить связанные данные'}</button>
      {preview&&<div className="usd-admin-car-merge-preview">
        <h3>{cleanVehicleLabel(preview.source.label)}{preview.target?' → '+cleanVehicleLabel(preview.target.label):''}</h3>
        <dl>{Object.entries(preview.counts).filter(([,count])=>count>0).map(([key,count])=><div key={key}><dt>{labels[key]??key}</dt><dd>{count}</dd></div>)}</dl>
        {Object.values(preview.counts).some(count=>count===0)&&<details className="usd-admin-car-merge-zero"><summary>Без связанных данных ({Object.values(preview.counts).filter(count=>count===0).length})</summary><dl>{Object.entries(preview.counts).filter(([,count])=>count===0).map(([key,count])=><div key={key}><dt>{labels[key]??key}</dt><dd>{count}</dd></div>)}</dl></details>}
        {preview.conflicts.length?<><h3>Операция заблокирована</h3><ul>{preview.conflicts.map(c=><li key={c}>{c}</li>)}</ul><p>Объединение пока не выполнено. Спортивные данные не изменены.</p>
          {mode==='merge'&&preview.closableVenueGrants?.map(grant=><div className="usd-admin-car-merge-grant" key={grant.id}>
            <strong>{grant.stageLabel}</strong><small>Допуск до {new Date(grant.expiresAt).toLocaleDateString('ru-RU')} · сервер не получал подписанный возврат.</small>
            {grantToClose!==grant.id?<button type="button" className="secondary-button" disabled={busy} onClick={()=>{resetGrant();setGrantToClose(grant.id)}}>Закрыть неиспользованный допуск</button>:<>
              <p>Проверьте ноутбук площадки: если есть непереданные результаты, сначала отправьте их. Закрытие запретит дальнейшую отправку по этому допуску для всего этапа. Файл на ноутбуке не удаляется.</p>
              <label className="usd-admin-car-merge-confirm-local"><input type="checkbox" checked={noLocalData} disabled={busy} onChange={e=>setNoLocalData(e.target.checked)}/>На ноутбуке нет непереданных данных этого этапа</label>
              <label>Для подтверждения введите ЗАКРЫТЬ<input value={grantConfirmation} disabled={busy} onChange={e=>setGrantConfirmation(e.target.value)} autoComplete="off"/></label>
              <button type="button" className="danger-button" disabled={busy||!noLocalData||grantConfirmation!=='ЗАКРЫТЬ'} onClick={()=>void closeGrant()}>Подтвердить закрытие</button>
              <button type="button" className="secondary-button" disabled={busy} onClick={resetGrant}>Отмена</button>
            </>}
          </div>)}
        </>:<>
          <p>После подтверждения исходная карточка будет удалена навсегда. Для продолжения введите <strong>{expected}</strong>.</p>
          <label>Подтверждение<input value={confirmation} autoComplete="off" disabled={busy} onChange={e=>setConfirmation(e.target.value)}/></label>
          <button type="button" className="danger-button" disabled={busy||confirmation!==expected} onClick={()=>void commit()}>{mode==='merge'?'Перенести и удалить исходную карточку':'Удалить навсегда'}</button>
        </>}
      </div>}
    </section>
  </PageFrame>;
}
