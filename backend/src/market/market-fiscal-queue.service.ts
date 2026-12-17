import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { requireCommercialRuntime } from './market-commercial-payment.service';
import { handoffReceipt, readFiscalSnapshot, type FiscalSelection } from './market-fiscal-policy';
import { MarketYooKassaError, type MarketYooKassa } from './market-yookassa';

const safeId = /^[a-z0-9_-]{1,64}$/i;
type Db = Prisma.TransactionClient;
type Finish = { status: 'REGISTERED' | 'PENDING' | 'FAILED'; receiptId: string } | { status: 'RETRY' | 'REVIEW' };
type Handoff = { attemptId: string; handoffKey: string; lines: FiscalSelection; expectedMinor: number };

function checkedSelection(value: unknown): FiscalSelection {
  if (!Array.isArray(value) || !value.length || value.length > 30) throw new ConflictException('Проверьте позиции выдачи.');
  const seen = new Set<string>();
  const result = value.map(line => {
    if (!line || typeof line.lineId !== 'string' || !safeId.test(line.lineId) || seen.has(line.lineId)
        || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 25) {
      throw new ConflictException('Проверьте позиции выдачи.');
    }
    seen.add(line.lineId);
    return { lineId: line.lineId as string, quantity: line.quantity as number };
  });
  return result.sort((a,b) => a.lineId < b.lineId ? -1 : a.lineId > b.lineId ? 1 : 0);
}

@Injectable()
export class MarketFiscalQueueService {
  constructor(private readonly db: PrismaService) {}

  async enqueueHandoff(input: Handoff) {
    return this.db.$transaction(tx => this.enqueueHandoffWithin(tx, input));
  }

  /** Future fulfillment adapters can enqueue in their stock transaction; no external calls here. */
  async enqueueHandoffWithin(tx: Db, input: Handoff) {
    requireCommercialRuntime(true);
    if (!safeId.test(input.attemptId) || !safeId.test(input.handoffKey)) throw new NotFoundException();
    const lines = checkedSelection(input.lines);
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "MarketCommercialPayment" WHERE id=${input.attemptId} FOR UPDATE`;
    if (!locked.length) throw new NotFoundException('Оплата не найдена.');
    const payment = await tx.marketCommercialPayment.findUniqueOrThrow({ where: { id: input.attemptId } });
    if (!payment.test || payment.state !== 'SUCCEEDED' || payment.receiptRegistration !== 'REGISTERED'
        || !payment.providerPaymentId || !payment.fiscalSnapshot) {
      throw new ConflictException('Оплата или чек предоплаты ещё не подтверждены.');
    }
    const snapshot = readFiscalSnapshot(payment.fiscalSnapshot);
    const { customer: _customer, ...payload } = handoffReceipt(snapshot, payment.providerPaymentId, lines, input.expectedMinor);
    // Always use the immutable email from the payment snapshot. Do not copy it into the outbox.
    const queued = await tx.marketFiscalOutbox.findUnique({
      where: { attemptId_handoffKey: { attemptId: payment.id, handoffKey: input.handoffKey } },
    });
    if (queued) {
      const expected = JSON.stringify(lines);
      if (JSON.stringify(checkedSelection(queued.lines)) !== expected) {
        throw new ConflictException('По этой выдаче уже записан другой состав чека.');
      }
      return { id: queued.id, state: queued.state };
    }

    const orderLines = await tx.marketOrderLine.findMany({
      where: { orderId: payment.orderId, id: { in: lines.map(line => line.lineId) } },
      select: { id: true, issuedQuantity: true },
    });
    const issued = new Map(orderLines.map(row => [row.id, row.issuedQuantity]));
    const already = await tx.marketFiscalOutbox.findMany({ where: { attemptId: payment.id }, select: { lines: true }, take: 251 });
    if (already.length > 250) throw new ConflictException('Слишком много операций выдачи. Нужна сверка.');
    const counted = new Map<string, number>();
    for (const row of already) for (const line of checkedSelection(row.lines)) {
      counted.set(line.lineId, (counted.get(line.lineId) ?? 0) + line.quantity);
    }
    if (lines.some(line => (counted.get(line.lineId) ?? 0) + line.quantity > (issued.get(line.lineId) ?? 0))) {
      throw new ConflictException('Чек превышает количество, фактически выданное покупателю.');
    }
    return tx.marketFiscalOutbox.create({
      data: { attemptId: payment.id, handoffKey: input.handoffKey, lines: [...lines], payload },
      select: { id: true, state: true },
    });
  }

  // Isolated staging only. Stable outbox id is the provider idempotency key.
  async claim() {
    requireCommercialRuntime(true);
    return this.db.$transaction(async tx => {
      const leaseToken = randomUUID();
      const [row] = await tx.$queryRaw<{ id: string }[]>`
        SELECT q.id FROM "MarketFiscalOutbox" q
        JOIN "MarketCommercialPayment" p ON p.id=q."attemptId"
        WHERE p.test=TRUE AND q."availableAt" <= clock_timestamp()
          AND (q.state='QUEUED' OR (q.state='LEASED' AND q."leaseUntil" <= clock_timestamp()))
        ORDER BY q."availableAt", q.id LIMIT 1 FOR UPDATE OF q SKIP LOCKED`;
      if (!row) return null;
      const item = await tx.marketFiscalOutbox.findUniqueOrThrow({
        where: { id: row.id }, include: { payment: { select: { shopId: true, providerPaymentId: true, fiscalSnapshot: true } } },
      });
      const [{ now }] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS "now"`;
      if (!item.providerReceiptId && now.getTime() - item.createdAt.getTime() >= 23 * 3600_000) {
        await tx.marketFiscalOutbox.update({
          where: { id: item.id }, data: { state: 'REVIEW', leaseToken: null, leaseUntil: null }, select: { id: true },
        });
        return null;
      }
      const payload = item.payload;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !item.payment.providerPaymentId) throw new ConflictException('Проверьте сохранённый чек.');
      const snapshot = readFiscalSnapshot(item.payment.fiscalSnapshot);
      await tx.marketFiscalOutbox.update({
        where: { id: item.id }, data: { state: 'LEASED', leaseToken, leaseUntil: new Date(now.getTime() + 60_000) },
        select: { id: true },
      });
      return { id: item.id, leaseToken, shopId: item.payment.shopId, paymentId: item.payment.providerPaymentId, receiptId: item.providerReceiptId,
        action: item.providerReceiptId ? 'READ' as const : 'CREATE' as const, payload: { ...payload, customer: { email: snapshot.email } },
      };
    });
  }

  /** Called explicitly by the staging fixture; no worker is registered at startup. */
  async processOne(provider: MarketYooKassa) {
    const job = await this.claim();
    if (!job) return false;
    let result: Finish;
    try {
      result = await provider.handoffReceipt({ key: job.id, shopId: job.shopId, paymentId: job.paymentId,
        receiptId: job.receiptId, payload: job.payload });
    } catch (error) {
      // Only ambiguous transport outcomes get retried. Mismatches and API rejection
      // retain the immutable job for manual review instead of generating new keys.
      result = { status: error instanceof MarketYooKassaError && error.kind === 'unavailable' ? 'RETRY' : 'REVIEW' };
    }
    try {
      return await this.finish(job.id, job.leaseToken, result);
    } catch (error) {
      // A receipt ID already belongs to a different outbox entry.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2010' && error.meta?.code === '23505') {
        return this.finish(job.id, job.leaseToken, { status: 'REVIEW' });
      }
      throw error;
    }
  }

  /** The worker must pass only observations authenticated with the configured provider. */
  async finish(id: string, leaseToken: string, observation: Finish) {
    requireCommercialRuntime(true);
    const receiptId = 'receiptId' in observation ? observation.receiptId : null;
    if (!safeId.test(id) || !safeId.test(leaseToken) || (receiptId !== null && !safeId.test(receiptId))) throw new NotFoundException();
    const next = observation.status === 'REGISTERED' ? 'REGISTERED'
      : observation.status === 'FAILED' || observation.status === 'REVIEW' ? 'REVIEW' : 'QUEUED';
    // Token fencing and expiration are evaluated by the same statement as the update.
    return Boolean(await this.db.$executeRaw`
      UPDATE "MarketFiscalOutbox" q
      SET state=${next}::"MarketFiscalOutboxState", "leaseToken"=NULL, "leaseUntil"=NULL,
          "availableAt"=clock_timestamp()+interval '2 minutes',
          "providerReceiptId"=COALESCE(${receiptId},q."providerReceiptId")
      FROM "MarketCommercialPayment" p
      WHERE p.id=q."attemptId" AND p.test=TRUE AND q.id=${id} AND q.state='LEASED'
        AND q."leaseToken"=${leaseToken} AND q."leaseUntil">clock_timestamp()
        AND (${receiptId}::text IS NULL OR q."providerReceiptId" IS NULL OR q."providerReceiptId"=${receiptId})`);
  }
}
