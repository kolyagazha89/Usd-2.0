import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CreditCard,
  MapPin,
  Search,
  Truck,
} from "lucide-react";
import { price, type CartLine } from "./market-model";
import {
  commercialApi,
  commercialItems,
  isQuote,
  orderTotal,
  failureText,
  confirmedValidationFailure,
  readDraftRecord,
  readPending,
  readPaymentKey,
  newKey,
  save,
  clear,
  type City,
  type CommercialDestination,
  type CommercialItem,
  type CommercialOrder,
  type CommercialPoint,
  type DeliveryDraft,
  type DeliveryQuote,
  type LocalReceivingOption,
  type PendingReserve,
  type PointPage,
  type ReserveRequest,
} from "./market-commercial-checkout-client";
import "./market-commercial-checkout.css";

export type MarketCommercialCheckoutProps = {
  salesOpen?: boolean;
  buyerId: string;
  items: readonly CartLine[];
  localOptions: readonly LocalReceivingOption[];
  deliveryWarehouseId: string | null;
  onOrder: (orderId: string) => void;
  onRefreshCart?: () => void;
  onOrders?: () => void;
  onPendingChange?: (pending: boolean) => void;
};
const optionKey = (o: LocalReceivingOption) =>
  `${o.method}:${o.warehouseId}:${o.stageId ?? ""}`;
const deliveryKey = "CDEK";
const saveError =
  "Не удалось сохранить параметры оформления в этом сеансе. Разрешите хранение данных сайта и повторите.";
const heading = (mode: "PICKUP_POINT" | "COURIER") =>
  mode === "PICKUP_POINT" ? "Пункт выдачи" : "Курьер до адреса";
const remaining = (date: string, now: number) =>
  Math.max(0, Math.ceil((Date.parse(date) - now) / 1000));
function timerText(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
function useClock(enabled: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (!enabled) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [enabled]);
  return now;
}
function Action({
  children,
  onClick,
  disabled = false,
  secondary = false,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  return (
    <button
      type="button"
      className={
        secondary ? "usd-commercial-text-action" : "usd-commercial-primary"
      }
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
function Feedback({
  children,
  alert = false,
}: {
  children: ReactNode;
  alert?: boolean;
}) {
  return (
    <div
      className={`usd-commercial-feedback${alert ? " is-error" : ""}`}
      role={alert ? "alert" : "status"}
    >
      {alert && <CircleAlert size={18} aria-hidden />}
      <span>{children}</span>
    </div>
  );
}
function Total({
  goods,
  delivery,
  total,
  children,
  local = false,
}: {
  goods: number;
  delivery?: number;
  total?: number;
  children?: ReactNode;
  local?: boolean;
}) {
  return (
    <div className="usd-commercial-total">
      <dl>
        {total !== undefined && (
          <div>
            <dt>Товары</dt>
            <dd>{price(goods)}</dd>
          </div>
        )}
        {delivery !== undefined && (
          <div>
            <dt>{local ? "Получение" : "Доставка"}</dt>
            <dd>{delivery === 0 ? "Бесплатно" : price(delivery)}</dd>
          </div>
        )}
        <div className="usd-commercial-total-value">
          <dt>{total !== undefined ? "Итого" : "Стоимость товаров"}</dt>
          <dd>{price(total ?? goods)}</dd>
        </div>
      </dl>
      {children}
    </div>
  );
}
// Delayed city/office reads have a scope, so a response from the previous city or query can never replace the current list.
function useSearch<T>(scope: string, load: () => Promise<T>, delay = 250) {
  const [retry, setRetry] = useState(0),
    [state, setState] = useState<{
      scope: string;
      data?: T;
      error?: string;
    } | null>(null);
  const loader = useRef(load);
  loader.current = load;
  useEffect(() => {
    if (!scope) return;
    let active = true;
    setState({ scope });
    const task = loader.current;
    const t = window.setTimeout(
      () =>
        void task().then(
          (data) => {
            if (active) setState({ scope, data });
          },
          (e) => {
            if (active) setState({ scope, error: failureText(e) });
          },
        ),
      delay,
    );
    return () => {
      active = false;
      window.clearTimeout(t);
    };
  }, [scope, retry, delay]);
  return {
    data: state?.scope === scope ? state.data : undefined,
    error: state?.scope === scope ? state.error : undefined,
    loading:
      Boolean(scope) &&
      (state?.scope !== scope || (!state.data && !state.error)),
    retry: () => setRetry((n) => n + 1),
  };
}
function CitySearch({
  draft,
  query,
  onQuery,
  onCity,
  disabled,
}: {
  draft: DeliveryDraft;
  query: string;
  onQuery: (q: string) => void;
  onCity: (c: City) => void;
  disabled: boolean;
}) {
  const term = query.trim(),
    result = useSearch(term.length >= 2 ? `${draft.draftId}:${term}` : "", () =>
      commercialApi.cities(draft.draftId, term),
    );
  const inputId = useId();
  return (
    <div className="usd-commercial-field-group">
      <label htmlFor={inputId}>Город доставки</label>
      <div className="usd-commercial-search">
        <Search size={18} aria-hidden />
        <input
          id={inputId}
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          maxLength={80}
          autoComplete="off"
          placeholder="Например, Тюмень"
          disabled={disabled}
        />
      </div>
      {term.length < 2 ? (
        <small className="usd-commercial-muted">
          Введите минимум две буквы
        </small>
      ) : result.loading ? (
        <Feedback>Ищем города…</Feedback>
      ) : result.error ? (
        <>
          <Feedback alert>{result.error}</Feedback>
          <Action secondary onClick={result.retry}>
            Повторить поиск
          </Action>
        </>
      ) : result.data?.length ? (
        <ul className="usd-commercial-results" aria-label="Найденные города">
          {result.data.map((c) => (
            <li key={c.code}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onCity(c)}
              >
                <MapPin size={18} aria-hidden />
                <span>{c.label}</span>
                <ChevronRight size={16} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Feedback>Город не найден. Проверьте название.</Feedback>
      )}
    </div>
  );
}
function PointPicker({
  draft,
  city,
  chosen,
  onPoint,
  disabled,
}: {
  draft: DeliveryDraft;
  city: City;
  chosen: CommercialPoint | null;
  onPoint: (p: CommercialPoint) => void;
  disabled: boolean;
}) {
  const [query, setQuery] = useState(""),
    [page, setPage] = useState(0),
    inputId = useId(),
    term = query.trim();
  const scope = `${draft.draftId}:${city.code}:${term}:${page}`;
  const result = useSearch<PointPage>(scope, () =>
    commercialApi.points(draft.draftId, city.code, term, page),
  );
  return (
    <div className="usd-commercial-field-group">
      <label htmlFor={inputId}>Найдите удобный пункт выдачи</label>
      <div className="usd-commercial-search">
        <Search size={18} aria-hidden />
        <input
          id={inputId}
          value={query}
          type="search"
          autoComplete="off"
          placeholder="Улица, адрес или код ПВЗ"
          maxLength={160}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
          disabled={disabled}
        />
      </div>
      {chosen &&
        !result.data?.items.some((item) => item.code === chosen.code) && (
          <div className="usd-commercial-chosen">
            <Check size={17} aria-hidden />
            <span>Выбран: {chosen.address}</span>
          </div>
        )}
      {result.loading ? (
        <Feedback>Загружаем пункты выдачи…</Feedback>
      ) : result.error ? (
        <>
          <Feedback alert>{result.error}</Feedback>
          <Action secondary onClick={result.retry}>
            Повторить поиск
          </Action>
        </>
      ) : result.data?.items.length ? (
        <>
          <small className="usd-commercial-muted" aria-live="polite">
            Найдено: {result.data.total}
          </small>
          <ul
            className="usd-commercial-results usd-commercial-points"
            aria-label="Пункты выдачи"
          >
            {result.data.items.map((p) => (
              <li key={p.code}>
                <button
                  type="button"
                  disabled={disabled}
                  className={chosen?.code === p.code ? "is-selected" : ""}
                  aria-pressed={chosen?.code === p.code}
                  onClick={() => onPoint(p)}
                >
                  <MapPin size={18} aria-hidden />
                  <span>
                    <strong>{p.address}</strong>
                    {p.workTime && <small>{p.workTime}</small>}
                    <small>СДЭК · {p.code}</small>
                  </span>
                  {chosen?.code === p.code ? (
                    <Check size={18} aria-hidden />
                  ) : (
                    <ChevronRight size={16} aria-hidden />
                  )}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <Feedback>
          Подходящих пунктов выдачи нет. Измените поиск или выберите курьера.
        </Feedback>
      )}
      {result.data && (page > 0 || result.data.hasMore) && (
        <nav
          className="usd-commercial-pagination"
          aria-label="Страницы пунктов выдачи"
        >
          <button
            type="button"
            disabled={disabled || page === 0}
            onClick={() => setPage((p) => p - 1)}
            aria-label="Предыдущая страница"
          >
            <ChevronLeft size={20} aria-hidden /> Назад
          </button>
          <span>{page + 1}</span>
          <button
            type="button"
            disabled={disabled || !result.data.hasMore}
            onClick={() => setPage((p) => p + 1)}
          >
            Дальше <ChevronRight size={20} aria-hidden />
          </button>
        </nav>
      )}
    </div>
  );
}
function DeliverySummary({
  quote,
  city,
  seconds,
}: {
  quote: DeliveryQuote;
  city: City | null;
  seconds: number;
}) {
  const d = quote.destination;
  return (
    <div className="usd-commercial-quote-summary">
      <div className="usd-commercial-quote-head">
        <span className="usd-commercial-quote-icon">
          {d.kind === "PICKUP_POINT" ? (
            <MapPin size={21} />
          ) : (
            <Truck size={21} />
          )}
        </span>
        <div>
          <strong>{heading(d.kind)} СДЭК</strong>
          <p>{city?.code === d.city ? city.label : null}</p>
          <p>{d.kind === "PICKUP_POINT" ? quote.point?.address : d.address}</p>
        </div>
      </div>
      <div className="usd-commercial-quote-meta">
        <span>
          {quote.workingDays.min === quote.workingDays.max
            ? quote.workingDays.min
            : `${quote.workingDays.min}–${quote.workingDays.max}`}{" "}
          раб. дн.
        </span>
        <span>
          {seconds > 0
            ? `Расчёт действует ${timerText(seconds)}`
            : "Срок расчёта истёк"}
        </span>
      </div>
      <p className="usd-commercial-muted">
        Предварительный расчёт. Адрес, доступность пункта и условия отправления
        подтвердим при подготовке заказа.
      </p>
    </div>
  );
}
export function MarketCommercialCheckout(props: MarketCommercialCheckoutProps) {
  // A buyer change or basket revision remounts all asynchronous reads and selections. An unresolved order is recovered by the buyer-scoped session key instead of a new basket.
  let items: CommercialItem[], scope: string, goods: number;
  try {
    items = commercialItems(props.items);
    goods = orderTotal(props.items);
    scope = JSON.stringify([props.deliveryWarehouseId, goods, items]);
  } catch {
    if (readPending(props.buyerId)) {
      items = [];
      goods = 0;
      scope = "pending-order-recovery";
    } else
      return (
        <Feedback alert>Проверьте товары и количество в корзине.</Feedback>
      );
  }
  return (
    <CheckoutSession
      key={`${props.buyerId}:${scope}`}
      {...props}
      source={items}
      goods={goods}
      scope={scope}
    />
  );
}
function CheckoutSession({
  buyerId,
  source,
  goods,
  scope,
  localOptions,
  deliveryWarehouseId,
  onOrder,
  onRefreshCart,
  onOrders,
  onPendingChange,
  salesOpen = true,
}: MarketCommercialCheckoutProps & {
  source: CommercialItem[];
  scope: string;
  goods: number;
}) {
  const initialRecord = useMemo(
    () => readDraftRecord(buyerId, scope),
    [buyerId, scope],
  );
  const [method, setMethod] = useState<string>(
    initialRecord && deliveryWarehouseId ? deliveryKey : "",
  );
  const [draft, setDraft] = useState<DeliveryDraft | null>(null),
    [quote, setQuote] = useState<DeliveryQuote | null>(null),
    [city, setCity] = useState<City | null>(initialRecord?.city ?? null),
    [cityQuery, setCityQuery] = useState("");
  const [deliveryMode, setDeliveryMode] = useState<"PICKUP_POINT" | "COURIER">(
      "PICKUP_POINT",
    ),
    [point, setPoint] = useState<CommercialPoint | null>(null),
    [address, setAddress] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const recipient = {
    name: recipientName.trim(),
    phone: recipientPhone.trim().replace(/[ ()-]/g, ""),
  };
  const recipientReady = /\p{L}/u.test(recipient.name) &&
    !/[\p{Cc}\p{Cf}<>]/u.test(recipient.name) &&
    /^\+[1-9]\d{8,14}$/.test(recipient.phone);
  const [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [pending, setPending] = useState<PendingReserve | null>(() =>
      readPending(buyerId),
    ),
    [recover, setRecover] = useState(false),
    [needNew, setNeedNew] = useState(false);
  const currentSalesOpen = useRef(salesOpen);
  currentSalesOpen.current = salesOpen;
  const lock = useRef(false),
    mounted = useRef(true),
    radioName = useId();
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {onPendingChange?.(Boolean(pending));}, [pending, onPendingChange]);
  const now = useClock(Boolean(quote)),
    seconds = quote ? remaining(quote.quoteExpiresAt, now) : 0;
  function putDraft(data: DeliveryDraft | DeliveryQuote) {
    setDraft(data);
    setQuote(isQuote(data) ? data : null);
    setRecover(false);
    setNeedNew(false);
    if (data.consumed && data.orderId) {
      clear(buyerId, "reserve");
      clear(buyerId, "draft");
      onOrder(data.orderId);
      return;
    }
    if (isQuote(data)) {
      if (data.accepted) { setRecipientName(""); setRecipientPhone(""); }
      setDeliveryMode(data.destination.kind);
      if (data.destination.kind === "PICKUP_POINT")
        setPoint(data.point ?? null);
      else setAddress(data.destination.address);
    }
  }
  function rememberCity(c: City) {
    setCity(c);
    setPoint(null);
    setQuote(null);
    const r = readDraftRecord(buyerId, scope);
    if (r && !save(buyerId, "draft", { ...r, city: c })) setError(saveError);
  }
  async function run(label: string, fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(label);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (mounted.current) setError(failureText(e));
    } finally {
      lock.current = false;
      if (mounted.current) setBusy("");
    }
  }
  async function openDelivery(fresh = false) {
    if (!deliveryWarehouseId) return;
    if (fresh) {
      clear(buyerId, "draft");
      setDraft(null);
      setQuote(null);
      setNeedNew(false);
      setRecover(false);
    }
    setMethod(deliveryKey);
    await run("Загружаем оформление…", async () => {
      let record = readDraftRecord(buyerId, scope);
      if (!record) {
        record = { scope, requestKey: newKey(), ...(city ? { city } : {}) };
        if (!save(buyerId, "draft", record)) {
          setError(saveError);
          return;
        }
      }
      try {
        const data = record.draftId
          ? await commercialApi.readDraft(
              record.draftId,
              deliveryWarehouseId,
              goods,
            )
          : await commercialApi.createDraft({
              requestKey: record.requestKey,
              warehouseId: deliveryWarehouseId,
              items: source,
              quotedGoodsMinor: goods,
            });
        if (!mounted.current) return;
        if (!save(buyerId, "draft", { ...record, draftId: data.draftId })) {
          setError(saveError);
          return;
        }
        putDraft(data);
      } catch (e) {
        if (mounted.current) {
          setError(failureText(e));
          const status = (e as { status?: number })?.status;
          setNeedNew(status === 404 || status === 409);
          setRecover(status !== 404 && status !== 409);
        }
      }
    });
  }
  // Resume a persisted draft only by reading/using its same creation key. Never create a new order during mount.
  useEffect(() => {
    if (initialRecord && deliveryWarehouseId && !pending) void openDelivery();
  }, []); // currently mounted scope only; StrictMode is guarded by lock
  function chooseMethod(value: string) {
    if (lock.current || pending) return;
    setError("");
    setRecover(false);
    setNeedNew(false);
    if (value === deliveryKey) {
      if (!draft) void openDelivery();
      else {
        setMethod(value);
        if (!quote) void checkDraft();
      }
    } else setMethod(value);
  }
  function switchCity() {
    setCity(null);
    setCityQuery("");
    setPoint(null);
    setQuote(null);
    setAddress("");
    setError("");
  }
  function changeDelivery() {
    if (quote?.accepted) {
      void openDelivery(true);
      return;
    }
    setQuote(null);
    setRecover(false);
    setError("");
  }
  const destination: CommercialDestination | null = city
    ? deliveryMode === "PICKUP_POINT" && point && point.city === city.code
      ? { kind: "PICKUP_POINT", city: city.code, pointCode: point.code }
      : deliveryMode === "COURIER" &&
          address.trim().length >= 5 &&
          /\p{L}/u.test(address) &&
          /\d/u.test(address)
        ? { kind: "COURIER", city: city.code, address: address.trim() }
        : null
    : null;
  async function calculate() {
    if (!draft || !destination) return;
    await run("Рассчитываем доставку…", async () => {
      try {
        const next = await commercialApi.quote(draft, destination);
        if (mounted.current) putDraft(next);
      } catch (e) {
        if (mounted.current) {
          setQuote(null);
          setError(failureText(e));
          setRecover(true);
        }
      }
    });
  }
  async function checkDraft() {
    if (!draft || !deliveryWarehouseId) {
      await openDelivery();
      return;
    }
    await run("Проверяем расчёт…", async () => {
      try {
        const next = await commercialApi.readDraft(
          draft.draftId,
          deliveryWarehouseId,
          goods,
        );
        if (mounted.current) putDraft(next);
      } catch (e) {
        if (mounted.current) {
          setError(failureText(e));
          setNeedNew(
            (e as { status?: number })?.status === 409 ||
              (e as { status?: number })?.status === 404,
          );
        }
      }
    });
  }
  function finishReservation(payload: ReserveRequest, orderId: string) {
    if (!mounted.current) return;
    clear(buyerId, "reserve");
    if (payload.receivingMethod === "COURIER") clear(buyerId, "draft");
    setPending(null);
    onOrder(orderId);
  }
  async function recoverReservation(payload: ReserveRequest) {
    const found = await commercialApi.recoverReservation(payload);
    if (!mounted.current) return;
    if (found) return finishReservation(payload, found.id);
    if (!currentSalesOpen.current) {
      setError("Заказ пока не найден. Магазин закрыт: новый запрос не отправлен.");
      return;
    }
    await submitReserve(payload, true);
  }
  async function submitReserve(
    payload: ReserveRequest,
    previousUncertain = false,
  ) {
    if (!currentSalesOpen.current) {
      setError("Магазин закрыт. Новый заказ не создан.");
      return;
    }
    const record = { payload, uncertain: true };
    if (!save(buyerId, "reserve", record)) {
      setError(saveError);
      return;
    }
    setPending(record);
    try {
      const order = await commercialApi.reserve(payload);
      finishReservation(payload, order.id);
    } catch (e) {
      if (!mounted.current) return;
      setError(failureText(e));
      if (!previousUncertain && confirmedValidationFailure(e)) {
        clear(buyerId, "reserve");
        setPending(null);
        setNeedNew(payload.receivingMethod === "COURIER");
      }
    }
  }
  function localReserve() {
    const local = localOptions.find((o) => optionKey(o) === method);
    if (!local) return;
    void run("Оформляем заказ…", () =>
      submitReserve({
        requestKey: newKey(),
        receivingMethod: local.method,
        warehouseId: local.warehouseId,
        ...(local.method === "EVENT" ? { stageId: local.stageId } : {}),
        items: source,
        quotedTotalMinor: goods,
      }),
    );
  }
  function deliveryReserve() {
    if (!salesOpen || !quote || Date.parse(quote.quoteExpiresAt) <= Date.now() || (!quote.accepted && !recipientReady)) return;
    const q = quote;
    void run(
      q.accepted ? "Оформляем заказ…" : "Подтверждаем доставку…",
      async () => {
        let accepted = q;
        if (!q.accepted) {
          try {
            accepted = await commercialApi.accept(q, recipient);
            if (mounted.current) {
              setRecipientName("");
              setRecipientPhone("");
              putDraft(accepted);
            }
          } catch (e) {
            if (mounted.current) {
              setError(failureText(e));
              setRecover(true);
            }
            return;
          }
        }
        if (!mounted.current) return;
        if (Date.parse(accepted.quoteExpiresAt) <= Date.now()) {
          setNeedNew(true);
          setError("Срок расчёта истёк. Рассчитайте доставку заново.");
          return;
        }
        await submitReserve({
          requestKey: newKey(),
          receivingMethod: "COURIER",
          draftId: accepted.draftId,
          quoteId: accepted.quoteId,
          quotedTotalMinor: accepted.totalMinor,
        });
      },
    );
  }
  if (pending)
    return (
      <section
        className="usd-commercial-checkout"
        aria-label="Проверка оформления"
      >
        <h2>Проверяем заказ</h2>
        <p className="usd-commercial-muted">
          {busy
            ? "Сохраняем заказ."
            : "Ответ не подтверждён. Не создавайте другой заказ: проверим тот же запрос."}
        </p>
        <div className="usd-commercial-total">
          <dl>
            <div className="usd-commercial-total-value">
              <dt>Сумма заказа</dt>
              <dd>{price(pending.payload.quotedTotalMinor)}</dd>
            </div>
          </dl>
        </div>
        {error && <Feedback alert>{error}</Feedback>}
        <Action
          disabled={Boolean(busy)}
          onClick={() =>
            void run("Проверяем заказ…", () =>
              recoverReservation(pending.payload),
            )
          }
        >
          {busy || "Проверить заказ"}
          {!busy && <ArrowRight size={18} aria-hidden />}
        </Action>
        {onOrders && (
          <Action secondary disabled={Boolean(busy)} onClick={onOrders}>
            Мои заказы
          </Action>
        )}
      </section>
    );
  if (!salesOpen)
    return <Feedback>Магазин закрыт для новых заказов. Уже оформленные доступны в истории.</Feedback>;
  return (
    <section className="usd-commercial-checkout" aria-label="Оформление заказа">
      <div className="usd-commercial-heading">
        <h2>
          {method === deliveryKey && !quote ? "Доставка СДЭК" : "Получение"}
        </h2>
        {method === deliveryKey ? (
          <Action
            secondary
            disabled={Boolean(busy)}
            onClick={() => chooseMethod("")}
          >
            Другой способ
          </Action>
        ) : (
          <span>{source.reduce((n, l) => n + l.quantity, 0)} ед.</span>
        )}
      </div>
      {method !== deliveryKey && (
        <fieldset className="usd-commercial-options">
          <legend className="usd-commercial-sr">Способ получения</legend>
          {localOptions.map((o) => (
            <label
              key={optionKey(o)}
              className={`usd-commercial-option${method === optionKey(o) ? " is-selected" : ""}`}
            >
              <input
                type="radio"
                name={radioName}
                checked={method === optionKey(o)}
                disabled={Boolean(busy)}
                onChange={() => chooseMethod(optionKey(o))}
              />
              <span>
                <strong>
                  {o.method === "EVENT" ? "На соревнованиях" : "Самовывоз"}
                </strong>
                <small>{o.label}</small>
                {o.description && <small>{o.description}</small>}
              </span>
              <span className="usd-commercial-option-cost">Бесплатно</span>
            </label>
          ))}
          {deliveryWarehouseId && (
            <label
              className={`usd-commercial-option${method === deliveryKey ? " is-selected" : ""}`}
            >
              <input
                type="radio"
                name={radioName}
                checked={method === deliveryKey}
                disabled={Boolean(busy)}
                onChange={() => chooseMethod(deliveryKey)}
              />
              <span>
                <strong>Доставка СДЭК</strong>
                <small>Пункт выдачи или курьер</small>
              </span>
              <Truck size={21} aria-hidden />
            </label>
          )}
        </fieldset>
      )}
      {localOptions.length === 0 && !deliveryWarehouseId && (
        <Feedback alert>
          Для всей корзины нет доступного способа получения. Проверьте товары.
        </Feedback>
      )}
      {method === deliveryKey && (
        <div className="usd-commercial-delivery">
          {!draft ? (
            <>
              {busy ? (
                <Feedback>{busy}</Feedback>
              ) : (
                <Action onClick={() => void openDelivery(needNew)}>
                  {needNew ? "Обновить оформление" : "Загрузить доставку"}
                </Action>
              )}
            </>
          ) : quote ? (
            <>
              <DeliverySummary quote={quote} city={city} seconds={seconds} />
              {seconds > 0 && !quote.accepted && !recover && !needNew && (
                <fieldset className="usd-commercial-recipient">
                  <legend>Получатель</legend>
                  <label className="usd-commercial-field-group">
                    Имя и фамилия получателя
                    <input type="text" autoComplete="section-usd-shipping shipping name" maxLength={250}
                      value={recipientName} disabled={Boolean(busy)} onChange={(e) => setRecipientName(e.target.value)} />
                  </label>
                  <label className="usd-commercial-field-group">
                    Телефон получателя
                    <input type="tel" inputMode="tel" autoComplete="section-usd-shipping shipping tel" maxLength={25}
                      placeholder="+7 999 123-45-67" value={recipientPhone} disabled={Boolean(busy)}
                      onChange={(e) => setRecipientPhone(e.target.value)} />
                  </label>
                  <small className="usd-commercial-muted">Эти данные нужны СДЭК для доставки и выдачи заказа.</small>
                </fieldset>
              )}
              {seconds > 0 && !recover && !needNew && (
                <Action
                  secondary
                  disabled={Boolean(busy)}
                  onClick={changeDelivery}
                >
                  Изменить доставку
                </Action>
              )}
            </>
          ) : city ? (
            <>
              <div className="usd-commercial-city">
                <div>
                  <small>Город доставки</small>
                  <strong>{city.label}</strong>
                </div>
                <Action secondary disabled={Boolean(busy)} onClick={switchCity}>
                  Изменить
                </Action>
              </div>
              <fieldset className="usd-commercial-segments">
                <legend className="usd-commercial-sr">Тип доставки СДЭК</legend>
                <label
                  className={
                    deliveryMode === "PICKUP_POINT" ? "is-selected" : ""
                  }
                >
                  <input
                    type="radio"
                    name={`${radioName}-cdek`}
                    checked={deliveryMode === "PICKUP_POINT"}
                    disabled={Boolean(busy)}
                    onChange={() => {
                      setDeliveryMode("PICKUP_POINT");
                      setError("");
                    }}
                  />
                  <MapPin size={18} aria-hidden /> Пункт выдачи
                </label>
                <label
                  className={deliveryMode === "COURIER" ? "is-selected" : ""}
                >
                  <input
                    type="radio"
                    name={`${radioName}-cdek`}
                    checked={deliveryMode === "COURIER"}
                    disabled={Boolean(busy)}
                    onChange={() => {
                      setDeliveryMode("COURIER");
                      setError("");
                    }}
                  />
                  <Truck size={18} aria-hidden /> Курьер
                </label>
              </fieldset>
              {deliveryMode === "PICKUP_POINT" ? (
                <PointPicker
                  key={`${draft.draftId}:${city.code}`}
                  draft={draft}
                  city={city}
                  chosen={point}
                  onPoint={setPoint}
                  disabled={Boolean(busy)}
                />
              ) : (
                <label className="usd-commercial-field-group">
                  Адрес доставки
                  <textarea
                    value={address}
                    rows={2}
                    maxLength={250}
                    autoComplete="street-address"
                    placeholder="Улица, дом, квартира, подъезд"
                    disabled={Boolean(busy)}
                    onChange={(e) => setAddress(e.target.value)}
                  />
                  <small className="usd-commercial-muted">
                    Укажите улицу и номер дома. Город выбран выше.
                  </small>
                </label>
              )}
            </>
          ) : (
            <CitySearch
              draft={draft}
              query={cityQuery}
              onQuery={setCityQuery}
              onCity={rememberCity}
              disabled={Boolean(busy)}
            />
          )}
        </div>
      )}
      {error && <Feedback alert>{error}</Feedback>}
      <Total
        goods={goods}
        local={Boolean(method && method !== deliveryKey)}
        delivery={
          method === deliveryKey && quote
            ? quote.deliveryMinor
            : method && method !== deliveryKey
              ? 0
              : undefined
        }
        total={
          method === deliveryKey && quote
            ? quote.totalMinor
            : method && method !== deliveryKey
              ? goods
              : undefined
        }
      >
        {method === deliveryKey ? (
          draft && (
            <>
              {needNew || (quote && seconds <= 0) ? (
                <Action
                  disabled={Boolean(busy)}
                  onClick={() => void openDelivery(true)}
                >
                  {busy || "Рассчитать заново"}
                  <ArrowRight size={18} aria-hidden />
                </Action>
              ) : recover ? (
                <Action
                  disabled={Boolean(busy)}
                  onClick={() => void checkDraft()}
                >
                  {busy || "Проверить расчёт"}
                </Action>
              ) : quote ? (
                <Action disabled={Boolean(busy) || (!quote.accepted && !recipientReady)} onClick={deliveryReserve}>
                  {busy ||
                    (quote.accepted
                      ? "Оформить заказ"
                      : "Подтвердить и оформить")}
                  <ArrowRight size={18} aria-hidden />
                </Action>
              ) : (
                <Action
                  disabled={Boolean(busy) || !destination}
                  onClick={() => void calculate()}
                >
                  {busy || "Рассчитать доставку"}
                  <ArrowRight size={18} aria-hidden />
                </Action>
              )}
            </>
          )
        ) : (
          <Action
            disabled={
              Boolean(busy) ||
              !localOptions.some((o) => optionKey(o) === method)
            }
            onClick={localReserve}
          >
            {busy || "Оформить заказ"}
            <ArrowRight size={18} aria-hidden />
          </Action>
        )}
        {onRefreshCart && error && !pending && (
          <Action secondary disabled={Boolean(busy)} onClick={onRefreshCart}>
            Обновить корзину
          </Action>
        )}
        <small className="usd-commercial-muted">
          Оплата будет на следующем шаге.
        </small>
      </Total>
    </section>
  );
}

export type MarketCommercialOrderPaymentProps = {
  buyerId: string;
  orderId: string;
  order?: CommercialOrder;
  salesOpen?: boolean;
  onOrder?: (order: CommercialOrder) => void;
  onOrders?: () => void;
};
const terminal = (status: CommercialOrder["paymentStatus"]) =>
  ["FUNDS_CONFIRMED", "REVIEW", "CANCELLED", "EXPIRED", "REFUNDED"].includes(
    status,
  );
export function MarketCommercialOrderPayment(
  props: MarketCommercialOrderPaymentProps,
) {
  return (
    <PaymentSession key={`${props.buyerId}:${props.orderId}`} {...props} />
  );
}
function PaymentSession({
  buyerId,
  orderId,
  order: initial,
  salesOpen = true,
  onOrder,
  onOrders,
}: MarketCommercialOrderPaymentProps) {
  const [order, setOrder] = useState<CommercialOrder | null>(
      initial?.id === orderId ? initial : null,
    ),
    [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [confirmation, setConfirmation] = useState<string | null>(null),
    [cancelConfirm, setCancelConfirm] = useState(false),
    [cancelUnknown, setCancelUnknown] = useState(false),
    [uncertain, setUncertain] = useState(() =>
      Boolean(readPaymentKey(buyerId, orderId)),
    );
  const lock = useRef(false),
    mounted = useRef(true),
    now = useClock(order?.state === "HELD");
  const liveSales = useRef(salesOpen); liveSales.current = salesOpen;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  function put(next: CommercialOrder) {
    setOrder(next);
    setCancelConfirm(false);
    onOrder?.(next);
    if (terminal(next.paymentStatus)) {
      clear(buyerId, `payment:${orderId}`);
      setUncertain(false);
      setConfirmation(null);
    }
  }
  async function perform(label: string, fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(label);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (mounted.current) setError(failureText(e));
    } finally {
      lock.current = false;
      if (mounted.current) setBusy("");
    }
  }
  async function read() {
    await perform("Загружаем заказ…", async () => {
      const next = await commercialApi.order(orderId);
      if (mounted.current) {
        put(next);
        setCancelUnknown(false);
        if (
          next.paymentStatus === "NOT_STARTED" ||
          next.paymentStatus === "PREPARED"
        )
          setUncertain(false);
      }
    });
  }
  useEffect(() => {
    if (!initial || initial.id !== orderId) void read();
  }, []);
  useEffect(() => {if(initial?.id===orderId) setOrder(initial);}, [initial,orderId]);
  async function start() {
    if (
      !salesOpen ||
      !order ||
      !order.canStartPayment ||
      Date.parse(order.expiresAt) <= Date.now()
    )
      return;
    const current = order;
    await perform("Открываем оплату…", async () => {
      let requestKey = readPaymentKey(buyerId, orderId);
      if (!requestKey) {
        if (current.paymentStatus === "PREPARED") {
          setError(
            "Оплата уже подготовлена в другом сеансе. Проверьте состояние заказа.",
          );
          setUncertain(true);
          return;
        }
        requestKey = newKey();
      }
      if (!save(buyerId, `payment:${orderId}`, requestKey)) {
        setError(saveError);
        return;
      }
      setUncertain(true);
      setConfirmation(null);
      try {
        const result = await commercialApi.payment(current, requestKey);
        if (!mounted.current) return;
        put(result.order);
        if (result.confirmationUrl && liveSales.current) {
          window.location.assign(result.confirmationUrl);
          return;
        }
        if (
          result.order.paymentStatus === "NOT_STARTED" ||
          result.order.paymentStatus === "PREPARED"
        )
          setUncertain(false);
      } catch (e) {
        if (mounted.current) {
          setError(failureText(e));
          setUncertain(true);
        }
      }
    });
  }
  async function reconcile() {
    if (!order) return;
    const current = order;
    await perform("Проверяем оплату…", async () => {
      setConfirmation(null);
      const result = await commercialApi.payment(current, null, true);
      if (!mounted.current) return;
      put(result.order);
      setConfirmation(liveSales.current ? result.confirmationUrl : null);
      if (
        result.order.paymentStatus === "NOT_STARTED" ||
        result.order.paymentStatus === "PREPARED"
      )
        setUncertain(false);
    });
  }
  if (!order)
    return (
      <section className="usd-commercial-checkout">
        <h2>Заказ</h2>
        {error ? (
          <Feedback alert>{error}</Feedback>
        ) : (
          <Feedback>Загружаем заказ…</Feedback>
        )}
        <Action disabled={Boolean(busy)} onClick={() => void read()}>
          Обновить
        </Action>
      </section>
    );
  const state = order.paymentStatus,
    statusText: Record<CommercialOrder["paymentStatus"], string> = {
      NOT_STARTED: "Ожидает оплаты",
      PREPARED: "Оплата подготовлена",
      CHECKING: "Проверяем оплату",
      FUNDS_CONFIRMED: "Оплата подтверждена",
      REVIEW: "Оплата требует проверки",
      CANCELLED: "Заказ отменён",
      EXPIRED: "Срок резерва истёк",
      REFUNDED: "Возврат завершён",
    };
  const time = remaining(order.expiresAt, now),
    canStart =
      salesOpen && order.canStartPayment &&
      time > 0 &&
      !uncertain &&
      !cancelUnknown &&
      (state !== "PREPARED" || Boolean(readPaymentKey(buyerId, orderId)));
  const fulfillment: Record<string, string> = {
    READY_FOR_PICKUP: "Заказ готов к получению",
    PACKED: "Заказ собран",
    DELIVERY_PREPARING: "Готовим отправление СДЭК",
    DELIVERY_CHECKING: "Проверяем отправление СДЭК",
    DELIVERY_CANCELLED: "Отправление СДЭК отменено",
    DELIVERY_REFUSED: "Посылка не вручена, уточняем возврат",
    IN_DELIVERY: "Посылка передана в СДЭК",
    AT_CDEK_POINT: "Заказ в пункте выдачи СДЭК",
    DELIVERED: "СДЭК вручил заказ",
    ISSUED: "Заказ выдан",
    PARTIAL: "Заказ выдан частично",
    REVIEW: "Выдача требует проверки",
  };
  return (
    <section
      className="usd-commercial-checkout usd-commercial-payment"
      aria-label="Оплата заказа"
    >
      <div className="usd-commercial-payment-title">
        <span>
          {state === "FUNDS_CONFIRMED" ? (
            <Check size={25} aria-hidden />
          ) : (
            <CreditCard size={24} aria-hidden />
          )}
        </span>
        <div>
          <h2>{statusText[state]}</h2>
          <p className="usd-commercial-muted">{order.locationLabel}</p>
        </div>
      </div>
      {state === "FUNDS_CONFIRMED" ? (
        <>
          <p>
            {fulfillment[order.fulfillmentStatus] ??
              "Средства подтверждены. Заказ ещё не готов к выдаче."}
            {order.fulfillmentStatus === "PARTIAL" &&
            order.orderedUnits &&
            order.issuedUnits != null
              ? ` (${order.issuedUnits} из ${order.orderedUnits})`
              : ""}
          </p>
          {order.deliveryTracking && (
            <p className="usd-commercial-muted">Номер отправления СДЭК: <strong>{order.deliveryTracking}</strong></p>
          )}
          {order.prepaymentStatus === "REGISTERED" ? (
            <p className="usd-commercial-muted">
              Чек предоплаты зарегистрирован.
            </p>
          ) : order.prepaymentStatus === "AWAITING" ? (
            <p className="usd-commercial-muted">
              Чек предоплаты ожидает подтверждения.
            </p>
          ) : order.prepaymentStatus === "REVIEW" ? (
            <Feedback alert>Чек предоплаты требует проверки.</Feedback>
          ) : null}
          {order.settlementStatus === "REGISTERED" &&
            ["ISSUED", "PARTIAL", "DELIVERED"].includes(order.fulfillmentStatus) && (
              <p className="usd-commercial-muted">
                Чек расчёта за выданные товары зарегистрирован.
              </p>
            )}
        </>
      ) : state === "REVIEW" ? (
        <Feedback alert>
          Не оплачивайте повторно. Требуется проверка состояния оплаты
          магазином.
        </Feedback>
      ) : state === "CHECKING" || uncertain ? (
        <Feedback>
          Если платёж начат, не оплачивайте повторно. Проверьте состояние.
        </Feedback>
      ) : state === "EXPIRED" ||
        state === "CANCELLED" ||
        state === "REFUNDED" ? (
        <p className="usd-commercial-muted">
          Этот заказ больше нельзя оплатить.
        </p>
      ) : time > 0 ? (
        <p className="usd-commercial-muted">
          Товары зарезервированы ещё {timerText(time)}.
        </p>
      ) : (
        <Feedback>Срок резерва истёк. Проверьте состояние заказа.</Feedback>
      )}
      {state === "PREPARED" && !readPaymentKey(buyerId, orderId) && (
        <Feedback>
          Оплата подготовлена в другом сеансе. Проверьте статус или отмените
          резерв.
        </Feedback>
      )}
      {!salesOpen && !terminal(state) && <Feedback>Магазин временно закрыт. Новая оплата недоступна, состояние заказа можно проверить.</Feedback>}
      {order.refundStatus === 'PARTIAL' && order.refundedMinor != null && <p className="usd-commercial-muted">Возвращено: {price(order.refundedMinor)}. Возврат частичный.</p>}
      {order.refundStatus === 'CHECKING' && <Feedback>Возврат средств проверяется.</Feedback>}
      {order.refundStatus === 'REVIEW' && <Feedback alert>Возврат требует проверки магазином.</Feedback>}
      {order.refundStatus === 'REFUNDED' && order.refundedMinor != null && <p className="usd-commercial-muted">Возвращено: {price(order.refundedMinor)}.</p>}
      {error && <Feedback alert>{error}</Feedback>}
      <Total
        goods={order.goodsMinor}
        local={order.receivingMethod !== "COURIER"}
        delivery={order.feeMinor}
        total={order.totalMinor}
      >
        {cancelConfirm ? (
          <>
            <Feedback>Отменить заказ? Резерв будет освобождён.</Feedback>
            <Action
              disabled={Boolean(busy)}
              onClick={() =>
                void perform("Отменяем заказ…", async () => {
                  try {
                    const next = await commercialApi.cancel(order.id);
                    if (mounted.current) put(next);
                  } catch (e) {
                    if (mounted.current) {
                      setError(failureText(e));
                      setCancelConfirm(false);
                      setCancelUnknown(true);
                    }
                  }
                })
              }
            >
              {busy || "Подтвердить отмену"}
            </Action>
            <Action
              secondary
              disabled={Boolean(busy)}
              onClick={() => setCancelConfirm(false)}
            >
              Сохранить заказ
            </Action>
          </>
        ) : (
          !terminal(state) &&
          (cancelUnknown ? (
            <Action disabled={Boolean(busy)} onClick={() => void read()}>
              Проверить заказ
            </Action>
          ) : confirmation && salesOpen ? (
            <Action
              disabled={Boolean(busy)}
              onClick={() => window.location.assign(confirmation)}
            >
              Перейти к оплате <ArrowRight size={18} aria-hidden />
            </Action>
          ) : canStart ? (
            <Action disabled={Boolean(busy)} onClick={() => void start()}>
              {busy || `Оплатить ${price(order.totalMinor)}`}
              <ArrowRight size={18} aria-hidden />
            </Action>
          ) : (
            <Action
              disabled={Boolean(busy)}
              onClick={() =>
                void (state === "CHECKING" || uncertain || state === "PREPARED"
                  ? reconcile()
                  : read())
              }
            >
              {busy || "Проверить статус"}
            </Action>
          ))
        )}
        {!cancelConfirm && order.canCancel && !uncertain && !cancelUnknown && (
          <Action
            secondary
            disabled={Boolean(busy)}
            onClick={() => setCancelConfirm(true)}
          >
            Отменить заказ
          </Action>
        )}
        {onOrders && (
          <Action secondary disabled={Boolean(busy)} onClick={onOrders}>
            <ArrowLeft size={17} aria-hidden /> Мои заказы
          </Action>
        )}
      </Total>
    </section>
  );
}
