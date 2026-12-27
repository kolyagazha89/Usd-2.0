import type { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { PreviewError } from './order-preview';
import {
  lockActiveAdmin,
  lockOrder,
  recordCarrierObservation,
  policy,
  source,
  cdekShipmentEnabled,
  tokenFromEnv,
} from './cdek-shipment';
import {
  CdekSandboxDispatch,
  type CarrierDispatch,
  type ShipmentRequest,
} from './cdek-shipment-wire';
import {
  CdekWaybillWire,
  validUuid,
  type PrintedWaybill,
  type CarrierRemoval,
} from './cdek-waybill-wire';
import { isDeepStrictEqual } from 'node:util';

type Db = Pick<PrismaService, '$transaction'>;
type Env = Record<string, string | undefined>;
export type ActionKind = 'WAYBILL' | 'CANCEL';
export type Action = {
  kind: ActionKind;
  state: 'SUBMITTED' | 'UNKNOWN' | 'ACCEPTED' | 'CONFIRMED';
  documentId: string | null;
};
export type Transport = {
  shipment: Pick<CarrierDispatch, 'verify'>;
  paper: PrintedWaybill & CarrierRemoval;
};
const hidden = (): never => {
    throw new PreviewError('HIDDEN');
  },
  changed = (): never => {
    throw new PreviewError('ORDER_CHANGED');
  };
const opts = { timeout: 30000 };
export function actionEnabled(env: Env) {
  return (
    cdekShipmentEnabled(env) &&
    env.USD_CDEK_SANDBOX_DOCUMENTS_ENABLED === 'true'
  );
}
export function actionTransport(
  env: Env = process.env,
  http: typeof fetch = fetch,
): Transport {
  if (!actionEnabled(env)) return hidden();
  const token = tokenFromEnv(env, http);
  return {
    shipment: new CdekSandboxDispatch(token, http),
    paper: new CdekWaybillWire(token, http),
  };
}
async function context(
  tx: Prisma.TransactionClient,
  admin: string,
  order: string,
  env: Env,
  write: boolean,
  allowReview = false,
) {
  if (!actionEnabled(env) || !/^[-\w]{1,128}$/.test(order)) return hidden();
  await lockActiveAdmin(tx, admin);
  await policy(tx, order, env, write);
  await lockOrder(tx, order);
  const s = await tx.marketCdekSandboxShipment.findUnique({
    where: { orderId: order },
    include: {
      order: {
        select: { state: true, checkout: { select: { version: true } } },
      },
      handover:true,
    },
  });
  if (
    !s ||
    (s.state !== 'TRACKING' && !(allowReview && s.state === 'REVIEW')) ||
    !validUuid(s.providerId) ||
    !s.trackingNumber ||
    !s.observedAt ||
    !s.order.checkout ||
    (s.order.state !== 'TEST_PAID' && !(allowReview && !write && s.order.state==='CANCELLED'))
  )
    return hidden();
  const rows = await tx.$queryRaw<
    Action[]
  >`SELECT kind,state,"documentId"::text FROM "MarketCdekSandboxAction" WHERE "shipmentId"=${s.id}`;
  if(s.order.state==='CANCELLED'&&!rows.some(a=>a.kind==='CANCEL'&&a.state==='CONFIRMED'))return hidden();
  return {
    s,
    id: s.providerId,
    track: s.trackingNumber,
    version: s.order.checkout.version,
    rows,
  };
}
type Context = Awaited<ReturnType<typeof context>>;
function eligible(c: Context, kind: ActionKind) {
  if (c.s.state !== 'TRACKING' || c.rows.some((a) => a.kind === 'CANCEL'))
    return false;
  return kind === 'CANCEL'
    ? !c.s.handover && c.s.carrierState === 'REGISTERED'
    : ['REGISTERED', 'IN_TRANSIT', 'AT_PICKUP'].includes(
        c.s.carrierState ?? '',
      );
}
async function requireFreshCarrier(t: Transport, c: Context, kind: ActionKind) {
  const current = await t.shipment.verify(
    c.s.requestBody as unknown as ShipmentRequest,
    c.id,
  );
  const at = current.observedAt.getTime(),
    prev = c.s.observedAt!.getTime();
  if (
    current.providerId !== c.id ||
    current.trackingNumber !== c.track ||
    !Number.isFinite(at) ||
    at < prev ||
    (at === prev && c.s.carrierStatus !== current.carrierStatus) ||
    !(kind === 'CANCEL'
      ? current.carrierState === 'REGISTERED'
      : ['REGISTERED', 'IN_TRANSIT', 'AT_PICKUP'].includes(
          current.carrierState,
        ))
  )
    return changed();
  return current;
}
// A type with this meaning is issued only before the durable action and before any carrier write.
export class CdekActionNotSent extends Error {}
async function requirePaidBinding(tx: Prisma.TransactionClient, order: string, c: Context, env: Env) {
    const paid = await source(tx, order, c.version, c.s.sellerReference, env);
    if (
      paid.attemptId !== c.s.paymentAttemptId ||
      paid.quoteId !== c.s.acceptedQuoteId ||
      !isDeepStrictEqual(paid.request, c.s.requestBody)
    )
      return changed();
}
const view = (c: Context) => ({
  test: true,
  orderId: c.s.orderId,
  waybill: c.rows.find((a) => a.kind === 'WAYBILL') ?? null,
  cancel: c.rows.find((a) => a.kind === 'CANCEL') ?? null,
  reviewOnly: c.s.state === 'REVIEW',
  canPrint: eligible(c, 'WAYBILL'),
  canCancel: eligible(c, 'CANCEL'),
});
export async function readActions(
  db: Db,
  admin: string,
  order: string,
  env: Env = process.env,
) {
  return db.$transaction(async (tx) =>
    view(await context(tx, admin, order, env, false, true)),
  );
}
export async function startAction(
  db: Db,
  t: Transport,
  admin: string,
  order: string,
  kind: ActionKind,
  confirmed: boolean,
  env: Env = process.env,
) {
  if (confirmed !== true || !['WAYBILL', 'CANCEL'].includes(kind)) return hidden();
  const created = await db.$transaction(async (tx) => {
    const c = await context(tx, admin, order, env, true);
    if (c.rows.some((a) => a.kind === kind)) return false;
    try {
      if (!eligible(c, kind)) return changed();
      await requirePaidBinding(tx, order, c, env);
      const evidence = await requireFreshCarrier(t, c, kind);
      if (evidence.observedAt > c.s.observedAt!) {
        // Persist the preflight watermark before dispatch, so later stale evidence cannot confirm a cancellation.
        await tx.marketCdekSandboxShipment.update({where:{id:c.s.id},data:{
          carrierStatus:evidence.carrierStatus,carrierState:evidence.carrierState,observedAt:evidence.observedAt,
        }});
        c.s.carrierStatus=evidence.carrierStatus;
        c.s.carrierState=evidence.carrierState;
        c.s.observedAt=evidence.observedAt;
      }
    } catch (e) {
      if (e instanceof PreviewError && e.reason === 'HIDDEN') throw e;
      throw new CdekActionNotSent(e instanceof Error ? e.message : 'PRECHECK');
    }
    const proof = { shipmentId: c.s.id, providerId: c.id, track: c.track, version: c.version,
      observedAt: c.s.observedAt!.getTime(), carrierStatus: c.s.carrierStatus, checkedAt: performance.now() };
    await tx.$executeRaw`INSERT INTO "MarketCdekSandboxAction"("shipmentId",kind,"actorId",state) VALUES(${c.s.id},${kind},${admin},'SUBMITTED')`;
    return proof;
  }, opts);
  // No re-send even if the worker restarts between commit and calling the test carrier.
  if (!created) return readActions(db, admin, order, env);
  return db.$transaction(async (tx) => {
    const c = await context(tx, admin, order, env, true),
      a = c.rows.find((x) => x.kind === kind);
    if (!a || a.state !== 'SUBMITTED') return view(c);
    if (kind === 'WAYBILL' && c.rows.some((x) => x.kind === 'CANCEL'))
      return changed();
    await requirePaidBinding(tx, order, c, env);
    // Locks cover this dispatch; reject a changed binding or an old preflight rather than issuing a new command.
    if (created.shipmentId !== c.s.id || created.providerId !== c.id || created.track !== c.track ||
        created.version !== c.version || created.carrierStatus !== c.s.carrierStatus ||
        created.observedAt !== c.s.observedAt!.getTime() || performance.now() - created.checkedAt > 6000)
      return changed();
    let state: Action['state'] = 'UNKNOWN',
      doc: string | null = null, removedAt:Date|null=null;
    try {
      if (kind === 'WAYBILL') {
        const id = await t.paper.create(c.id);
        if (validUuid(id)) {
          doc = id;
          state = 'ACCEPTED';
        }
      } else {
        const removal = await t.paper.remove(c.id,c.track,c.s.observedAt!);
        state='ACCEPTED';
        if (removal.state==='CONFIRMED' && Number.isFinite(removal.removedAt.getTime()) &&
            removal.removedAt > c.s.observedAt! && removal.removedAt.getTime() <= Date.now()+60000) {
          state='CONFIRMED';
          removedAt=removal.removedAt;
        }
      }
    } catch {
      /* Unknown outcome. Only read-only reconciliation may follow. */
    }
    if (removedAt) await tx.marketCdekSandboxShipment.update({
      where:{id:c.s.id},data:{carrierStatus:'REMOVED',carrierState:'UNKNOWN',observedAt:removedAt},
    });
    await tx.$executeRaw`UPDATE "MarketCdekSandboxAction" SET state=${state},"documentId"=${doc}::uuid WHERE "shipmentId"=${c.s.id} AND kind=${kind}`;
    a.state = state;
    a.documentId = doc;
    return view(c);
  }, opts);
}
export async function bindWaybill(
  db: Db,
  t: Transport,
  admin: string,
  order: string,
  candidate: string,
  env: Env = process.env,
) {
  if (!validUuid(candidate)) return hidden();
  return db.$transaction(async (tx) => {
    const c = await context(tx, admin, order, env, false),
      a = c.rows.find((x) => x.kind === 'WAYBILL');
    if (
      !a ||
      c.rows.some((x) => x.kind === 'CANCEL') ||
      (a.documentId && a.documentId !== candidate)
    )
      return changed();
    await t.paper.bind(candidate, c.id, c.track);
    await tx.$executeRaw`UPDATE "MarketCdekSandboxAction" SET state='ACCEPTED',"documentId"=${candidate}::uuid WHERE "shipmentId"=${c.s.id} AND kind='WAYBILL'`;
    a.state = 'ACCEPTED';
    a.documentId = candidate;
    return view(c);
  }, opts);
}
export async function downloadWaybill(
  db: Db,
  t: Transport,
  admin: string,
  order: string,
  env: Env = process.env,
) {
  return db.$transaction(async (tx) => {
    const c = await context(tx, admin, order, env, false),
      a = c.rows.find((x) => x.kind === 'WAYBILL');
    if (!a || !validUuid(a.documentId) || !eligible(c, 'WAYBILL'))
      return changed();
    await requireFreshCarrier(t, c, 'WAYBILL');
    return t.paper.pdf(a.documentId, c.id, c.track);
  }, opts);
}
export async function reconcileRemoval(
  db: Db,
  t: Transport,
  admin: string,
  order: string,
  env: Env = process.env,
) {
  return db.$transaction(async (tx) => {
    const c = await context(tx, admin, order, env, false, true),
      a = c.rows.find((x) => x.kind === 'CANCEL');
    if (!a) return changed();
    // Share reconciliation policy with order tracking, including monotonic observation and conflict handling.
    const proof = await t.shipment.verify(c.s.requestBody as unknown as ShipmentRequest,c.id);
    Object.assign(c.s,await recordCarrierObservation(tx,c.s,c.id,proof));
    a.state=(await tx.marketCdekSandboxAction.findUniqueOrThrow({
      where:{shipmentId_kind:{shipmentId:c.s.id,kind:'CANCEL'}},select:{state:true},
    })).state as Action['state'];
    return view(c);
  }, opts);
}
