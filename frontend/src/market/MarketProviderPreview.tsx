import { useId, useRef, useState } from 'react';
import { CreditCard, FlaskConical } from 'lucide-react';
import { apiPost } from '../api';
import { PublicReadError } from '../public/PremiumUI';
import { usePublicResource } from '../public/use-public-resource';
import { marketMethod, price, type MarketFulfillment } from './market-model';

type Choice = { method: 'PICKUP' | 'EVENT'; eventId: string | null; label: string };
type Preview = {
  enabled: boolean; state: 'NOT_STARTED' | 'OPEN' | 'PENDING' | 'CANCELED' | 'SUCCEEDED' | 'LATE_SUCCESS' | 'REVIEW';
  orderState: string; receipt: 'UNKNOWN' | 'PENDING' | 'REGISTERED' | 'FAILED';
  canStart: boolean; canResolve: boolean; totalMinor: number; options: Choice[]; selected: Choice | null;
};

const statuses: Record<Preview['state'], string> = {
  NOT_STARTED: 'Оплата не начата',
  OPEN: 'Открываем оплату',
  PENDING: 'Ждём ответ платёжного стенда',
  CANCELED: 'Стенд отклонил оплату',
  SUCCEEDED: 'Тестовая оплата подтверждена',
  LATE_SUCCESS: 'Ответ пришёл поздно. Заказ не передан в выдачу',
  REVIEW: 'Резерв закрыт. Платёж нужно сверить',
};
const receiptStatuses: Record<Preview['receipt'], string> = {
  UNKNOWN: 'Не подтверждён', PENDING: 'Ожидает регистрации', REGISTERED: 'Зарегистрирован на стенде',
  FAILED: 'Не зарегистрирован: нужна сверка',
};

const choiceKey = (choice: Choice) => choice.eventId ?? 'pickup';

export function MarketProviderPreview({ orderId, onRefresh, intent }: { orderId: string; onRefresh: () => void; intent?: MarketFulfillment }) {
  const title = useId();
  const url = '/market/provider-preview/orders/' + encodeURIComponent(orderId);
  const remote = usePublicResource<Preview>(url);
  const [value, setValue] = useState<Preview | null>(null);
  const [selection, setSelection] = useState('');
  const [busy, setBusy] = useState(false);
  const pendingRequest = useRef(false);
  const [failure, setFailure] = useState<'UNKNOWN' | 'REJECTED' | null>(null);
  const item = value ?? remote.data;

  function readBack() {
    setValue(null);
    setFailure(null);
    remote.retry();
    onRefresh();
  }

  async function submit(action: 'start' | 'resolve', payload: object) {
    if (pendingRequest.current || failure) return;
    pendingRequest.current = true;
    setBusy(true);
    try {
      const current = await apiPost<Preview>(url + '/' + action, payload);
      setValue(current);
      onRefresh();
    } catch (error) {
      // A timeout may happen after a successful write. Don't replay from the UI.
      const status = (error as { status?: number } | null)?.status;
      setFailure(status && status >= 400 && status < 500 ? 'REJECTED' : 'UNKNOWN');
    } finally {
      pendingRequest.current = false;
      setBusy(false);
    }
  }

  if (item?.enabled === false) return null;
  const preferred = selection || (item?.selected ? choiceKey(item.selected) : intent?.method==='EVENT'?intent.eventId:'pickup');
  const choice = item?.options.find(option => choiceKey(option) === preferred);
  const lockedChoice = item?.state === 'OPEN' ? item.selected : null;
  const startChoice = lockedChoice ?? choice;
  return <section className="u-panel usd-market-card usd-market-provider" aria-labelledby={title} aria-busy={busy || remote.loading}>
    <p className="usd-market-notice"><FlaskConical size={16} aria-hidden="true"/> Стенд USD Market · без списаний</p>
    <h3 id={title}>Оплата заказа</h3>
    {!item && !remote.failed && <p role="status">Загружаем состояние оплаты…</p>}
    {remote.failed && <PublicReadError retry={readBack} stale={Boolean(item)}>Не удалось проверить оплату на стенде.</PublicReadError>}
    {item && <>
      <p role="status">
        {item.state === 'NOT_STARTED' && item.orderState === 'EXPIRED' ? 'Резерв истёк. Оплату начать нельзя.'
          : item.state === 'NOT_STARTED' && item.orderState === 'CANCELLED' ? 'Заказ отменён.' : statuses[item.state]}
      </p>
      <dl className="usd-market-quote">
        <div><dt>{['SUCCEEDED','LATE_SUCCESS'].includes(item.state)?'Сумма заказа':'К оплате на стенде'}</dt><dd>{price(item.totalMinor)}</dd></div>
        {item.selected && <div><dt>{marketMethod[item.selected.method]}</dt><dd>{item.selected.label}</dd></div>}
        {['SUCCEEDED','LATE_SUCCESS'].includes(item.state) && <div><dt>Чек</dt><dd>{receiptStatuses[item.receipt]}</dd></div>}
      </dl>
      {item.state==='NOT_STARTED'&&!item.canStart&&item.orderState==='HELD'&&<small>Стенд не принимает новые оплаты.</small>}
      {failure ? <div className="usd-market-provider-recovery">
        <p role="alert">{failure==='UNKNOWN'?'Ответ не пришёл. Сначала проверьте состояние заказа, не повторяйте оплату.'
          :'Операция недоступна на стенде. Обновите состояние заказа.'}</p>
        <button type="button" className="u-btn u-primary" onClick={readBack}>Проверить состояние</button>
      </div> : !remote.loading && !remote.failed && <>
        {item.canStart && <>
          {!choice&&!lockedChoice&&<p role="status">Выбранный способ больше недоступен. Выберите другой.</p>}
          {(item.options.length > 1 || !choice) && !lockedChoice && <fieldset className="usd-market-provider-options">
            <legend>Как заберёте заказ?</legend>
            {item.options.map(option => <label key={choiceKey(option)}>
              <input type="radio" name={title + '-delivery'} value={choiceKey(option)}
                checked={Boolean(choice && choiceKey(option) === choiceKey(choice))}
                onChange={() => setSelection(choiceKey(option))} disabled={busy}/>
              <span>{marketMethod[option.method]} <small>{option.label}</small></span>
            </label>)}
          </fieldset>}
          <button type="button" className="u-btn u-primary" disabled={busy || !startChoice}
            onClick={() => startChoice && void submit('start', { method: startChoice.method, eventId: startChoice.eventId, expectedTotalMinor: item.totalMinor })}>
            <CreditCard size={16} aria-hidden="true"/> {busy ? 'Проверяем…' : item.state === 'OPEN' ? 'Продолжить тестовую оплату' : 'Начать тестовую оплату'}
          </button>
        </>}
        {item.canResolve && <div className="u-actions">
          <button type="button" className="u-btn u-primary" disabled={busy}
            onClick={() => void submit('resolve',{ decision: 'APPROVE' })}>Имитировать оплату</button>
          <button type="button" className="u-btn u-quiet" disabled={busy}
            onClick={() => void submit('resolve',{ decision: 'DECLINE' })}>Имитировать отказ</button>
        </div>}
      </>}
    </>}
  </section>;
}
