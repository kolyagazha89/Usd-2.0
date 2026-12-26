import {usePublicResource} from '../public/use-public-resource';

const rows = [
 ['shop','Тестовый магазин и касса','Тестовый магазин можно создать после регистрации в ЮKassa, без договора. Для стенда нужны его реквизиты, параметры чека и почта для квитанций.'],
 ['redirect','Возврат в магазин','Нужен HTTPS-адрес стенда в списке разрешённых адресов.'],
 ['carrier','Доступ к API СДЭК','Тестовые ключи API СДЭК есть в документации. Тестового личного кабинета нет.'],
 ['parcels','Маршрут и упаковка','Проверьте тестовый маршрут, тарифы, вес в граммах и размеры упаковки каждого тестового SKU.'],
] as const;
const states={READY:'Формат проверен',MISSING:'Не заполнено',INVALID:'Нужно исправить',DISABLED:'Тестовый режим выключен'};
type State=keyof typeof states;
type Report={mode:'OFFLINE_CONFIGURATION_ONLY';checks:Record<typeof rows[number][0],State>;eligibleForExternalRehearsal:boolean;externalVerified:false;commercialReady:false};
function valid(value:unknown):value is Report {
 if(!value||typeof value!=='object')return false;
 const r=value as Partial<Report>,checks=r.checks;
 return r.mode==='OFFLINE_CONFIGURATION_ONLY' && r.externalVerified===false && r.commercialReady===false &&
  !!checks && typeof checks==='object' && rows.every(([id])=>typeof checks[id]==='string' && Object.hasOwn(states,checks[id])) &&
  r.eligibleForExternalRehearsal===rows.every(([id])=>checks[id]==='READY');
}

export default function MarketProviderOnboarding(){
 const {data,loading,failed,retry}=usePublicResource<unknown>('/market/admin/sandbox/provider-onboarding');
 return <section className="usd-provider-setup" aria-labelledby="market-provider-setup-heading">
  <h2 id="market-provider-setup-heading">Подключение оплаты и доставки</h2>
  <p>Проверяем настройки стенда без обращения к ЮKassa и СДЭК. Деньги не списываются, посылки не отправляются.</p>
  {loading?<p role="status">Проверяем настройки…</p>:failed||!valid(data)?<p role="alert">Не удалось проверить настройки. Статус подключения неизвестен.</p>:<>
   {(['ЮKassa','СДЭК'] as const).map((provider,i)=><section key={provider} aria-label={provider}>
    <h3>{provider}</h3>
    <dl>{rows.slice(i*2,i*2+2).map(([id,label,hint])=><div key={id}><dt>{label}</dt><dd><span>{states[data.checks[id]]}</span>
     {(data.checks[id]==='MISSING'||data.checks[id]==='INVALID')&&<small>{hint}</small>}</dd></div>)}</dl>
   </section>)}
   <p role="status"><strong>{data.eligibleForExternalRehearsal?'Формат настроек проверен.':'Настройки ещё не готовы к проверке у поставщиков.'}</strong>{' '}Доступ к API, тестовая оплата, чек и отправление этим отчётом не подтверждаются.</p>
  </>}
  <button type="button" className="secondary-button" disabled={loading} onClick={retry}>Повторить проверку</button>
 </section>;
}
