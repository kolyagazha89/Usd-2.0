import {useId} from 'react';
import {CirclePause} from 'lucide-react';
import './market-launch-readiness.css';

type SavedMarket = {
  storefrontPaused?: boolean;
  paymentProvider?: string;
  deliverySetup?: {packages?: readonly unknown[]}|null;
};

export default function MarketLaunchReadiness({saved}:{saved?:SavedMarket}){
 const title=useId();
 const packCount=saved?.deliverySetup?.packages?.length??0;
 const articleWord=new Intl.PluralRules('ru').select(packCount);
 const packageState=packCount
  ?'Упаковка сохранена: '+packCount+' '+(articleWord==='one'?'артикул':articleWord==='few'?'артикула':'артикулов')
  :'Упаковка не настроена';
 return <section className="market-launch-readiness" aria-labelledby={title}>
  <header>
   <div><h3 id={title}>Готовность к продажам</h3><p>Здесь показаны только сохранённые настройки и ограничения этой версии.</p></div>
   <span className="market-launch-status"><CirclePause size={16} aria-hidden="true"/>Рабочие продажи не запущены</span>
  </header>
  <dl>
   <div><dt>Витрина</dt>
    <dd>{saved?.storefrontPaused?'Принудительная пауза сохранена':'Принудительная пауза не задана'}</dd>
    <dd>Снятие паузы не включает списания и отправку заказов.</dd></div>
   <div><dt>Оплата и чеки</dt>
    <dd>{saved?.paymentProvider==='YOOKASSA'?'ЮKassa выбрана в настройках':'Провайдер не выбран'}</dd>
    <dd>На стенде проверяется сценарий без списаний. Для продаж нужны рабочий договор, касса и проверка чеков и возвратов.</dd></div>
   <div><dt>Доставка</dt>
    <dd>{packageState}</dd>
    <dd><span>Доставка недоступна покупателям</span>. Проверен учебный расчёт СДЭК. Нужны рабочий тариф, оформление отправления и отслеживание.</dd></div>
   <div><dt>Документы магазина</dt>
    <dd>Готовность не подтверждена</dd>
    <dd>До продаж надо подтвердить продавца, условия доставки и возврата, НДС и маркировку ассортимента.</dd></div>
  </dl>
 </section>;
}
