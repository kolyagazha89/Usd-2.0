import { apiGet, apiPostOnce } from "../api";
import type { CartLine } from "./market-model";

const base = "/market/commercial";
const drafts = `${base}/delivery/drafts`;
const orders = `${base}/orders`;
const id = (v: string) => encodeURIComponent(v);
const integer = (v: unknown, min = 0, max = 100_100_000): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
export const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
    v,
  );
const key = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const text = (v: unknown, max = 500): v is string =>
  typeof v === "string" &&
  v.trim().length > 0 &&
  v.length <= max &&
  !/[\p{Cc}\p{Cf}]/u.test(v);
const date = (v: unknown): v is string =>
  typeof v === "string" &&
  /^\d{4}-\d{2}-\d{2}T/.test(v) &&
  Number.isFinite(Date.parse(v));
const bad = (): never => {
  throw new Error(
    "Не удалось подтвердить ответ магазина. Проверьте состояние заказа.",
  );
};
export const failureText = (error: unknown) => {
  const status = (error as { status?: unknown })?.status;
  if (status === 401 || status === 403)
    return "Сеанс завершён или аккаунт не подтверждён. Войдите заново.";
  if (status === 404)
    return "Данные оформления больше недоступны. Обновите корзину.";
  if (status === 409)
    return "Корзина, остатки или условия доставки изменились. Проверьте актуальные данные.";
  if (status === 429) return "Слишком много запросов. Попробуйте чуть позже.";
  if (status === 503 || status === 502 || status === 504)
    return "Сервис временно недоступен. Проверьте состояние перед повтором.";
  if (status === 400) return "Проверьте выбранные данные и адрес.";
  return "Не удалось получить подтверждение. Проверьте соединение и состояние оформления.";
};
export const confirmedValidationFailure = (e: unknown) =>
  [400, 409].includes(Number((e as { status?: unknown })?.status));
export type CommercialItem = Readonly<{
  skuId: string;
  quantity: number;
  expectedPriceMinor: number;
  expectedColor?: string;
  expectedSize?: string;
}>;
export type LocalReceivingOption = Readonly<{
  method: "PICKUP" | "EVENT";
  warehouseId: string;
  stageId?: string;
  label: string;
  description?: string;
}>;
export type CommercialDestination = Readonly<
  | { kind: "PICKUP_POINT"; city: number; pointCode: string }
  | { kind: "COURIER"; city: number; address: string }
>;
export type City = Readonly<{ code: number; label: string }>;
export type CommercialPoint = Readonly<{
  code: string;
  city: number;
  address: string;
  name?: string;
  workTime?: string;
}>;
export type PointPage = Readonly<{
  items: readonly CommercialPoint[];
  total: number;
  page: number;
  hasMore: boolean;
  compatibility: "PHYSICAL_LIMITS_ONLY";
}>;
export type DeliveryDraft = Readonly<{
  draftId: string;
  warehouseId: string;
  goodsMinor: number;
  currency: "RUB";
  expiresAt: string;
  accepted: boolean;
  consumed: boolean;
  orderId?: string;
}>;
export type DeliveryQuote = DeliveryDraft &
  Readonly<{
    quoteId: string;
    proof: "ESTIMATE_ONLY";
    destination: CommercialDestination;
    point?: CommercialPoint;
    workingDays: { min: number; max: number };
    deliveryMinor: number;
    totalMinor: number;
    quoteExpiresAt: string;
  }>;
export function isQuote(d: DeliveryDraft | DeliveryQuote): d is DeliveryQuote {
  return "quoteId" in d;
}
export type DeliveryRecipient = Readonly<{ name: string; phone: string }>;
export type DeliverySelection = Readonly<{
  draftId: string;
  quoteId: string;
  quotedTotalMinor: number;
}>;
export type LocalReserve = Readonly<{
  requestKey: string;
  receivingMethod: "PICKUP" | "EVENT";
  warehouseId: string;
  stageId?: string;
  items: readonly CommercialItem[];
  quotedTotalMinor: number;
}>;
export type CourierReserve = Readonly<{
  requestKey: string;
  receivingMethod: "COURIER";
  draftId: string;
  quoteId: string;
  quotedTotalMinor: number;
}>;
export type ReserveRequest = LocalReserve | CourierReserve;
export type PaymentStatus =
  | "NOT_STARTED"
  | "PREPARED"
  | "CHECKING"
  | "FUNDS_CONFIRMED"
  | "REVIEW"
  | "CANCELLED"
  | "EXPIRED"
  | "REFUNDED";
export type CommercialOrder = Readonly<{
  id: string;
  state: string;
  receivingMethod: "PICKUP" | "EVENT" | "COURIER";
  locationLabel: string;
  createdAt: string;
  expiresAt: string;
  goodsMinor: number;
  feeMinor: number;
  totalMinor: number;
  currency: "RUB";
  paymentStatus: PaymentStatus;
  canStartPayment: boolean;
  canCancel: boolean;
  fulfillmentStatus: string;
  deliveryTracking?: string;
  prepaymentStatus?: string;
  settlementStatus?: string;
  refundStatus?: "NONE"|"CHECKING"|"PARTIAL"|"REFUNDED"|"REVIEW";
  refundedMinor?: number|null;
  orderedUnits?: number;
  issuedUnits?: number | null;
  lines: readonly {
    id: string;
    title: string;
    variant: string;
    skuCode: string;
    priceMinor: number;
    quantity: number;
    subtotalMinor: number;
    color?: string | null;
    size?: string | null;
    photoAssetId?: string | null;
  }[];
}>;
export const orderTotal = (lines: readonly CartLine[]) =>
  lines.reduce((s, l) => s + l.priceMinor * l.quantity, 0);
export function commercialItems(lines: readonly CartLine[]): CommercialItem[] {
  if (!lines.length || lines.length > 30) return bad();
  const seen = new Set<string>();
  return [...lines]
    .sort((a, b) => (a.skuId < b.skuId ? -1 : 1))
    .map((l) => {
      if (
        !key(l.skuId) ||
        seen.has(l.skuId) ||
        !integer(l.quantity, 1, 25) ||
        !integer(l.priceMinor, 1, 10_000_000) ||
        Boolean(l.color) !== Boolean(l.size) ||
        (l.color && !text(l.color, 54)) ||
        (l.size && !text(l.size, 32))
      )
        return bad();
      seen.add(l.skuId);
      return {
        skuId: l.skuId,
        quantity: l.quantity,
        expectedPriceMinor: l.priceMinor,
        ...(l.color && l.size
          ? { expectedColor: l.color, expectedSize: l.size }
          : {}),
      };
    });
}
function asPoint(raw: unknown, city?: number): CommercialPoint {
  if (
    !object(raw) ||
    !key(raw.code) ||
    !integer(raw.city, 1, 2147483647) ||
    (city !== undefined && raw.city !== city) ||
    !text(raw.address) ||
    (raw.name !== undefined && !text(raw.name)) ||
    (raw.workTime !== undefined && !text(raw.workTime))
  )
    return bad();
  return {
    code: raw.code,
    city: raw.city,
    address: raw.address,
    ...(typeof raw.name === "string" ? { name: raw.name } : {}),
    ...(typeof raw.workTime === "string" ? { workTime: raw.workTime } : {}),
  };
}
function asDestination(raw: unknown): CommercialDestination {
  if (!object(raw) || !integer(raw.city, 1, 2147483647)) return bad();
  if (raw.kind === "PICKUP_POINT" && key(raw.pointCode))
    return { kind: raw.kind, city: raw.city, pointCode: raw.pointCode };
  if (raw.kind === "COURIER" && text(raw.address, 250))
    return { kind: raw.kind, city: raw.city, address: raw.address };
  return bad();
}
function asDraft(
  raw: unknown,
  expectedWarehouse?: string,
  expectedGoods?: number,
  expectedId?: string,
): DeliveryDraft | DeliveryQuote {
  if (
    !object(raw) ||
    !uuid(raw.draftId) ||
    !key(raw.warehouseId) ||
    !integer(raw.goodsMinor, 1, 100_000_000) ||
    raw.currency !== "RUB" ||
    !date(raw.expiresAt) ||
    typeof raw.accepted !== "boolean" ||
    typeof raw.consumed !== "boolean" ||
    (expectedWarehouse !== undefined &&
      raw.warehouseId !== expectedWarehouse) ||
    (expectedGoods !== undefined && raw.goodsMinor !== expectedGoods) ||
    (expectedId !== undefined && raw.draftId !== expectedId) ||
    raw.consumed !== uuid(raw.orderId)
  )
    return bad();
  const d: DeliveryDraft = {
    draftId: raw.draftId,
    warehouseId: raw.warehouseId,
    goodsMinor: raw.goodsMinor,
    currency: "RUB",
    expiresAt: raw.expiresAt,
    accepted: raw.accepted,
    consumed: raw.consumed,
    ...(typeof raw.orderId === "string" ? { orderId: raw.orderId } : {}),
  };
  if (raw.quoteId === undefined) {
    if (raw.accepted && !raw.consumed) return bad();
    return d;
  }
  if (
    !uuid(raw.quoteId) ||
    raw.proof !== "ESTIMATE_ONLY" ||
    !integer(raw.deliveryMinor) ||
    !integer(raw.totalMinor, 1) ||
    raw.totalMinor !== d.goodsMinor + raw.deliveryMinor ||
    !date(raw.quoteExpiresAt) ||
    Date.parse(raw.quoteExpiresAt) > Date.parse(d.expiresAt) ||
    !object(raw.workingDays) ||
    !integer(raw.workingDays.min, 0, 365) ||
    !integer(raw.workingDays.max, raw.workingDays.min, 365)
  )
    return bad();
  const destination = asDestination(raw.destination),
    point =
      raw.point === undefined
        ? undefined
        : asPoint(raw.point, destination.city);
  if (
    (destination.kind === "PICKUP_POINT" &&
      point?.code !== destination.pointCode) ||
    (destination.kind === "COURIER" && point !== undefined)
  )
    return bad();
  return {
    ...d,
    quoteId: raw.quoteId,
    proof: "ESTIMATE_ONLY",
    destination,
    ...(point ? { point } : {}),
    workingDays: { min: raw.workingDays.min, max: raw.workingDays.max },
    deliveryMinor: raw.deliveryMinor,
    totalMinor: raw.totalMinor,
    quoteExpiresAt: raw.quoteExpiresAt,
  };
}
export function asOrder(raw: unknown, expectedId?: string): CommercialOrder {
  if (
    !object(raw) ||
    !uuid(raw.id) ||
    (expectedId !== undefined && raw.id !== expectedId) ||
    !text(raw.state, 64) ||
    !["PICKUP", "EVENT", "COURIER"].includes(String(raw.receivingMethod)) ||
    !text(raw.locationLabel) ||
    !date(raw.createdAt) ||
    !date(raw.expiresAt) ||
    !integer(raw.goodsMinor, 1) ||
    !integer(raw.feeMinor) ||
    !integer(raw.totalMinor, 1) ||
    raw.goodsMinor + raw.feeMinor !== raw.totalMinor ||
    raw.currency !== "RUB" ||
    ![
      "NOT_STARTED",
      "PREPARED",
      "CHECKING",
      "FUNDS_CONFIRMED",
      "REVIEW",
      "CANCELLED",
      "EXPIRED",
      "REFUNDED",
    ].includes(String(raw.paymentStatus)) ||
    typeof raw.canStartPayment !== "boolean" ||
    typeof raw.canCancel !== "boolean" ||
    !text(raw.fulfillmentStatus, 64) ||
    !Array.isArray(raw.lines) ||
    !raw.lines.length ||
    raw.lines.length > 30
  )
    return bad();
  const lines = raw.lines.map((l) => {
    if (
      !object(l) ||
      !key(l.id) ||
      !text(l.title, 120) ||
      !text(l.variant, 200) ||
      !text(l.skuCode, 64) ||
      !integer(l.priceMinor, 1, 10_000_000) ||
      !integer(l.quantity, 1, 25) ||
      l.subtotalMinor !== l.quantity * l.priceMinor
    )
      return bad();
    return {
      id: l.id,
      title: l.title,
      variant: l.variant,
      skuCode: l.skuCode,
      priceMinor: l.priceMinor,
      quantity: l.quantity,
      subtotalMinor: l.subtotalMinor as number,
      ...(l.color === null || text(l.color, 54) ? { color: l.color } : {}),
      ...(l.size === null || text(l.size, 32) ? { size: l.size } : {}),
      ...(l.photoAssetId === null || key(l.photoAssetId)
        ? { photoAssetId: l.photoAssetId }
        : {}),
    };
  });
  if (
    lines.reduce((s, l) => s + l.subtotalMinor, 0) !== raw.goodsMinor ||
    (Boolean(raw.canStartPayment) &&
      !["NOT_STARTED", "PREPARED"].includes(String(raw.paymentStatus)))
  )
    return bad();
  return {
    id: raw.id,
    state: raw.state,
    receivingMethod: raw.receivingMethod as CommercialOrder["receivingMethod"],
    locationLabel: raw.locationLabel,
    createdAt: raw.createdAt,
    expiresAt: raw.expiresAt,
    goodsMinor: raw.goodsMinor,
    feeMinor: raw.feeMinor,
    totalMinor: raw.totalMinor,
    currency: "RUB",
    paymentStatus: raw.paymentStatus as PaymentStatus,
    canStartPayment: raw.canStartPayment,
    canCancel: raw.canCancel,
    fulfillmentStatus: raw.fulfillmentStatus,
    ...(raw.receivingMethod === "COURIER" &&
        typeof raw.deliveryTracking === "string" && /^\d{5,24}$/.test(raw.deliveryTracking)
      ? {deliveryTracking:raw.deliveryTracking} : {}),
    ...(text(raw.prepaymentStatus, 64)
      ? { prepaymentStatus: raw.prepaymentStatus }
      : {}),
    ...(text(raw.settlementStatus, 64)
      ? { settlementStatus: raw.settlementStatus }
      : {}),
    ...(['NONE','CHECKING','PARTIAL','REFUNDED','REVIEW'].includes(String(raw.refundStatus))?{refundStatus:raw.refundStatus as CommercialOrder['refundStatus']}:{}),
    ...(raw.refundedMinor===null||integer(raw.refundedMinor,0,raw.totalMinor)?{refundedMinor:raw.refundedMinor}:{}),
    ...(integer(raw.orderedUnits, 1, 250)
      ? { orderedUnits: raw.orderedUnits }
      : {}),
    ...(raw.issuedUnits === null || integer(raw.issuedUnits, 0, 250)
      ? { issuedUnits: raw.issuedUnits }
      : {}),
    lines,
  };
}
export const safeConfirmation = (raw: unknown): string | null => {
  if (
    typeof raw !== "string" ||
    raw.length > 4096 ||
    /[\s\p{Cc}\p{Cf}]/u.test(raw)
  )
    return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" &&
      !u.port &&
      !u.username &&
      !u.password &&
      !u.hash &&
      ["yoomoney.ru", "yookassa.ru"].includes(u.hostname)
      ? u.href
      : null;
  } catch {
    return null;
  }
};
const post = <T>(path: string, body: unknown) => apiPostOnce<T>(path, body);
export const commercialApi = {
  async createDraft(input: {
    requestKey: string;
    warehouseId: string;
    items: readonly CommercialItem[];
    quotedGoodsMinor: number;
  }) {
    return asDraft(
      await post(drafts, input),
      input.warehouseId,
      input.quotedGoodsMinor,
    );
  },
  async readDraft(draftId: string, warehouseId: string, goodsMinor: number) {
    return asDraft(
      await apiGet<unknown>(`${drafts}/${id(draftId)}`),
      warehouseId,
      goodsMinor,
      draftId,
    );
  },
  async cities(draftId: string, q: string): Promise<readonly City[]> {
    const raw = await apiGet<unknown>(
      `${drafts}/${id(draftId)}/cities?${new URLSearchParams({ q })}`,
    );
    if (!Array.isArray(raw) || raw.length > 30) return bad();
    const seen = new Set<number>();
    return raw.map((c) => {
      if (
        !object(c) ||
        !integer(c.code, 1, 2147483647) ||
        !text(c.label) ||
        seen.has(c.code)
      )
        return bad();
      seen.add(c.code);
      return { code: c.code, label: c.label };
    });
  },
  async points(
    draftId: string,
    city: number,
    q: string,
    page: number,
  ): Promise<PointPage> {
    const raw = await apiGet<unknown>(
      `${drafts}/${id(draftId)}/points?${new URLSearchParams({ city: String(city), q, page: String(page) })}`,
    );
    if (
      !object(raw) ||
      !Array.isArray(raw.items) ||
      raw.items.length > 20 ||
      raw.page !== page ||
      !integer(raw.total, 0, 5000) ||
      typeof raw.hasMore !== "boolean" ||
      raw.compatibility !== "PHYSICAL_LIMITS_ONLY"
    )
      return bad();
    const items = raw.items.map((p) => asPoint(p, city));
    if (
      new Set(items.map((p) => p.code)).size !== items.length ||
      raw.hasMore !== page * 20 + items.length < raw.total ||
      items.length > raw.total
    )
      return bad();
    return {
      items,
      total: raw.total,
      page,
      hasMore: raw.hasMore,
      compatibility: "PHYSICAL_LIMITS_ONLY",
    };
  },
  async quote(draft: DeliveryDraft, destination: CommercialDestination) {
    const q = asDraft(
      await post(`${drafts}/${id(draft.draftId)}/quote`, destination),
      draft.warehouseId,
      draft.goodsMinor,
      draft.draftId,
    );
    if (
      !isQuote(q) ||
      q.accepted ||
      q.consumed ||
      q.destination.city !== destination.city ||
      q.destination.kind !== destination.kind ||
      (destination.kind === "PICKUP_POINT"
        ? q.destination.kind !== "PICKUP_POINT" ||
          q.destination.pointCode !== destination.pointCode
        : q.destination.kind !== "COURIER" ||
          q.destination.address !==
            destination.address.normalize("NFKC").trim().replace(/ +/g, " "))
    )
      return bad();
    return q;
  },
  async accept(q: DeliveryQuote, recipient: DeliveryRecipient) {
    const body: DeliverySelection & { recipient: DeliveryRecipient } = {
      recipient,
      draftId: q.draftId,
      quoteId: q.quoteId,
      quotedTotalMinor: q.totalMinor,
    };
    const accepted = asDraft(
      await post(`${base}/delivery/accept`, body),
      q.warehouseId,
      q.goodsMinor,
      q.draftId,
    );
    if (
      !isQuote(accepted) ||
      !accepted.accepted ||
      accepted.consumed ||
      accepted.quoteId !== q.quoteId ||
      accepted.totalMinor !== q.totalMinor ||
      accepted.deliveryMinor !== q.deliveryMinor ||
      accepted.quoteExpiresAt !== q.quoteExpiresAt ||
      JSON.stringify(accepted.destination) !== JSON.stringify(q.destination) ||
      JSON.stringify(accepted.point) !== JSON.stringify(q.point)
    )
      return bad();
    return accepted;
  },
  async reserve(payload: ReserveRequest) {
    const o = asOrder(await post(orders, payload));
    if (
      o.receivingMethod !== payload.receivingMethod ||
      o.totalMinor !== payload.quotedTotalMinor
    )
      return bad();
    return o;
  },
  async recoverReservation(payload: ReserveRequest): Promise<CommercialOrder | null> {
    if (!uuid(payload.requestKey)) return bad();
    let raw: unknown;
    try {
      raw = await apiGet<unknown>(`${orders}/recovery/${id(payload.requestKey)}`);
    } catch (e) {
      if ((e as { status?: number })?.status === 404) return null;
      throw e;
    }
    const o = asOrder(raw);
    if (o.receivingMethod !== payload.receivingMethod || o.totalMinor !== payload.quotedTotalMinor) return bad();
    return o;
  },
  async orderList(
    page = 0,
  ): Promise<{ items: CommercialOrder[]; hasMore: boolean }> {
    if (!integer(page, 0, 99)) return bad();
    const raw = await apiGet<unknown>(
      `${orders}/me?${new URLSearchParams({ page: String(page) })}`,
    );
    if (
      !object(raw) ||
      !Array.isArray(raw.items) ||
      raw.items.length > 20 ||
      typeof raw.hasMore !== "boolean"
    )
      return bad();
    const items = raw.items.map((row) => asOrder(row));
    if (new Set(items.map((order) => order.id)).size !== items.length)
      return bad();
    return { items, hasMore: raw.hasMore };
  },
  async cancel(orderId: string) {
    return asOrder(await post(`${orders}/${id(orderId)}/cancel`, {}), orderId);
  },
  async order(orderId: string) {
    return asOrder(
      await apiGet<unknown>(`${orders}/me/${id(orderId)}`),
      orderId,
    );
  },
  async payment(
    order: CommercialOrder,
    requestKey: string | null,
    reconcile = false,
  ) {
    const raw = await post<unknown>(
      `${orders}/${id(order.id)}/payment${reconcile ? "/reconcile" : ""}`,
      reconcile ? {} : { requestKey },
    );
    if (!object(raw)) return bad();
    const next = asOrder(raw.order, order.id);
    if (
      next.totalMinor !== order.totalMinor ||
      next.goodsMinor !== order.goodsMinor ||
      next.feeMinor !== order.feeMinor ||
      next.receivingMethod !== order.receivingMethod
    )
      return bad();
    const confirmationUrl =
      raw.confirmationUrl === null
        ? null
        : safeConfirmation(raw.confirmationUrl);
    if (
      raw.confirmationUrl !== null &&
      (!confirmationUrl || next.paymentStatus !== "CHECKING")
    )
      return bad();
    return { order: next, confirmationUrl };
  },
};

// No private address, account email, provider URL or token is persisted in the browser.
type DraftRecord = {
  scope: string;
  requestKey: string;
  draftId?: string;
  city?: City;
};
export type PendingReserve = { payload: ReserveRequest; uncertain: boolean };
const storageKey = (buyerId: string, name: string) =>
  `usd:market:commercial-v1:${buyerId}:${name}`;
const read = (buyerId: string, name: string): unknown => {
  try {
    return JSON.parse(
      sessionStorage.getItem(storageKey(buyerId, name)) ?? "null",
    );
  } catch {
    return null;
  }
};
export const save = (buyerId: string, name: string, value: unknown) => {
  try {
    sessionStorage.setItem(storageKey(buyerId, name), JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};
export const clear = (buyerId: string, name: string) => {
  try {
    sessionStorage.removeItem(storageKey(buyerId, name));
    return true;
  } catch {
    return false;
  }
};
export function readDraftRecord(
  buyerId: string,
  scope: string,
): DraftRecord | null {
  const r = read(buyerId, "draft");
  if (
    !object(r) ||
    r.scope !== scope ||
    !uuid(r.requestKey) ||
    (r.draftId !== undefined && !uuid(r.draftId))
  )
    return null;
  const city =
    object(r.city) && integer(r.city.code, 1, 2147483647) && text(r.city.label)
      ? { code: r.city.code, label: r.city.label }
      : undefined;
  return {
    scope,
    requestKey: r.requestKey,
    ...(typeof r.draftId === "string" ? { draftId: r.draftId } : {}),
    ...(city ? { city } : {}),
  };
}
function reservePayload(raw: unknown): raw is ReserveRequest {
  if (
    !object(raw) ||
    !uuid(raw.requestKey) ||
    !integer(raw.quotedTotalMinor, 1)
  )
    return false;
  if (raw.receivingMethod === "COURIER")
    return (
      uuid(raw.draftId) && uuid(raw.quoteId) && Object.keys(raw).length === 5
    );
  if (
    (raw.receivingMethod !== "EVENT" && raw.receivingMethod !== "PICKUP") ||
    !key(raw.warehouseId) ||
    (raw.receivingMethod === "EVENT" && !key(raw.stageId)) ||
    (raw.receivingMethod === "PICKUP" && raw.stageId !== undefined) ||
    !Array.isArray(raw.items) ||
    raw.items.length < 1 ||
    raw.items.length > 30
  )
    return false;
  return (
    raw.items.every(
      (l) =>
        object(l) &&
        key(l.skuId) &&
        integer(l.quantity, 1, 25) &&
        integer(l.expectedPriceMinor, 1, 10_000_000) &&
        ((l.expectedColor === undefined && l.expectedSize === undefined) ||
          (text(l.expectedColor, 54) && text(l.expectedSize, 32))),
    ) &&
    raw.items.reduce((s, l) => s + l.quantity * l.expectedPriceMinor, 0) ===
      raw.quotedTotalMinor
  );
}
export function readPending(buyerId: string): PendingReserve | null {
  const r = read(buyerId, "reserve");
  return object(r) &&
    reservePayload(r.payload) &&
    typeof r.uncertain === "boolean"
    ? { payload: r.payload, uncertain: r.uncertain }
    : null;
}
export function readPaymentKey(buyerId: string, orderId: string) {
  const value = read(buyerId, `payment:${orderId}`);
  return uuid(value) ? value : null;
}
export function newKey() {
  return crypto.randomUUID();
}
