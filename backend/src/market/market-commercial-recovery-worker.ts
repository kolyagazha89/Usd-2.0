import { Logger, ServiceUnavailableException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { readLiveMerchantConfig } from './market-commercial-config';
import type { MarketCommercialFulfillmentService } from './market-commercial-fulfillment.service';
import { commercialOperatorPolicy } from './market-commercial-operator-actions';
import type { MarketCommercialOrderService } from './market-commercial-order.service';
import type { MarketCommercialRefundService } from './market-commercial-refund.service';
import { marketConnectionUsesUtc } from './market-connection-clock';
import { realStockEnabled } from './market-stock-access';
import { LiveYooKassaMerchant, type LiveMerchantConfig } from './provider-live/yookassa-live';

type Env = Readonly<Record<string, string | undefined>>;
type Lane = 'payment' | 'prepayment' | 'handover' | 'refund';
type Position = { position: Date; id: string };
type Candidate = Position & { orderId: string };
type CarrierPass = { checked:number; review:number };
type Options = { env?:Env;merchantFactory?:(config:LiveMerchantConfig)=>LiveYooKassaMerchant;carrier?:{reconcileDue(limit:number):Promise<CarrierPass>} };
type Pass = { attempted:number; failed:number; expired:number; expiryReview:number; carrierChecked:number; carrierReview:number };
const tickMs = 60_000;
const empty = (): Pass => ({attempted:0,failed:0,expired:0,expiryReview:0,carrierChecked:0,carrierReview:0});

/**
 * Existing orders only, on an explicitly enabled central runtime. All work
 * comes from persistent order/claim rows. The cursor only avoids starvation;
 * losing it on restart cannot lose an intent. One bounded read per lane, with
 * no create/refund/dispatch POST ever reachable from this worker.
 * Several API processes may observe the same GET; projection uses the same
 * order locks and durable evidence constraints as manual recovery.
 */
export class MarketCommercialRecoveryWorker implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private stopped = false;
  private carrierRunning = false;
  private readonly env: Env;
  private readonly progress: Partial<Record<Lane, Position>> = {};
  private readonly logger = new Logger(MarketCommercialRecoveryWorker.name);

  constructor(
    private readonly db: PrismaService,
    private readonly orders: Pick<MarketCommercialOrderService,'expireDue'|'reconcilePayment'>,
    private readonly fulfillment: Pick<MarketCommercialFulfillmentService,'refreshPrepayment'|'reconcileSettlement'>,
    private readonly refunds: Pick<MarketCommercialRefundService,'recoverClaimedRefund'>,
    private readonly options: Options = {},
  ) { this.env = options.env ?? process.env; }

  private enabled() {
    return this.env.USD_MARKET_COMMERCIAL_RECOVERY_ENABLED === 'true'
      && commercialOperatorPolicy(this.env).available && realStockEnabled(this.env);
  }
  onModuleInit() {
    if (this.timer || !this.enabled()) return;
    this.timer = setInterval(() => {
      void this.runOnce().then(result=>{
        if(result.failed||result.expiryReview||result.carrierReview)this.logger.warn('Commercial market recovery has unresolved operations.');
      }).catch(()=>this.logger.warn('Commercial market recovery will retry.'));
    }, tickMs);
    this.timer.unref?.();
  }
  onModuleDestroy() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
  async runOnce(): Promise<Pass> {
    const report = empty();
    if (this.stopped || this.running || !this.enabled()) return report;
    this.running = true;
    let carrierWork:Promise<CarrierPass>|null=null;
    try {
      const now = await this.db.$transaction(async tx=>{
        if (!await marketConnectionUsesUtc(tx)) throw new ServiceUnavailableException('Складскому подключению требуется UTC.');
        const [row] = await tx.$queryRaw<{now:Date}[]>`SELECT clock_timestamp() AS "now"`;
        if (!row || !Number.isFinite(row.now.getTime())) throw new ServiceUnavailableException('Складские часы недоступны.');
        return row.now;
      });
      // These classes permit history recovery even if new-store admission/CMS pause
      // or merchant POST flag is off. Provider calls still require live credentials.
      const policy = commercialOperatorPolicy(this.env);
      const config = readLiveMerchantConfig(this.env);
      const expire = this.orders.expireDue(25).then(result=>{
        report.expired=result.released;report.expiryReview=result.needsReview.length;
      }).catch(()=>{report.expiryReview++;});
      carrierWork=this.pollCarrier();
      if (!config || !policy.paymentReconcile) await expire;
      else {
        const merchant=this.options.merchantFactory?.(config)??new LiveYooKassaMerchant(config);
        const lanes:Lane[]=['payment',...(policy.fulfillment?['prepayment','handover'] as const:[]),...(policy.refund?['refund'] as const:[])];
        await Promise.all([expire,...lanes.map(async lane=>{
          try{
            const candidate=await this.next(lane,now,config.shopId);
            if(!candidate||this.stopped||!this.enabled())return;
            report.attempted++;
            switch(lane){
              case 'payment':await this.orders.reconcilePayment(candidate.orderId,candidate.id,merchant);break;
              case 'prepayment':await this.fulfillment.refreshPrepayment(candidate.orderId,merchant);break;
              case 'handover':await this.fulfillment.reconcileSettlement(candidate.orderId,candidate.id,merchant);break;
              case 'refund':await this.refunds.recoverClaimedRefund(candidate.orderId,candidate.id,merchant);
            }
          }catch{report.failed++;}
        })]);
      }
    }finally{this.running=false;}
    // Carrier service may progress more slowly than a financial tick. Release
    // the finance latch before awaiting it; the carrier has its own latch and
    // durable per-order admission, so it cannot starve expiry or YooKassa reads.
    const carrier=await carrierWork;
    if(carrier){report.carrierChecked=carrier.checked;report.carrierReview=carrier.review;}
    return report;
  }

  private async pollCarrier():Promise<CarrierPass> {
    const {carrier}=this.options;
    if(!carrier||this.carrierRunning||this.stopped||!this.enabled()||
       this.env.USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED!=='true'||this.env.USD_CDEK_LIVE_ENABLED!=='true')
      return {checked:0,review:0};
    this.carrierRunning=true;
    try{return await carrier.reconcileDue(4);}
    catch{return {checked:0,review:1};}
    finally{this.carrierRunning=false;}
  }

  private async next(lane: Lane, now: Date, shopId: string): Promise<Candidate | undefined> {
    const previous=this.progress[lane], [result]=await this.db.$queryRaw<Candidate[]>(query(lane,now,shopId,previous));
    if (result) this.progress[lane]={position:result.position,id:result.id};
    else delete this.progress[lane];
    return result;
  }
}
function query(lane: Lane, now: Date, shopId: string, previous: Position | undefined) {
  // Column choices are static code (never interpolated strings/inputs); all
  // timestamps, account scope, and cursors are bound parameters.
  const cursor=(at:Prisma.Sql,id:Prisma.Sql)=>previous?Prisma.sql`AND (${at},${id})>(${previous.position},${previous.id})`:Prisma.empty;
  const cutoff=new Date(now.getTime()-tickMs);
  if(lane==='payment')return Prisma.sql`
    SELECT i.id,i."orderId",i."createdAt" AS "position" FROM "MarketCommercialPaymentIntent" i
    WHERE i."shopId"=${shopId} AND i."dispatchState"='CLAIMED' AND i.state='AWAITING_EVIDENCE'
      AND i."claimedAt"<=${cutoff} AND (i."observedAt" IS NULL OR i."observedAt"<=${cutoff})
      ${cursor(Prisma.sql`i."createdAt"`,Prisma.sql`i.id`)}
    ORDER BY i."createdAt",i.id LIMIT 1`;
  if(lane==='prepayment')return Prisma.sql`
    SELECT o.id,o.id AS "orderId",o."createdAt" AS "position" FROM "MarketCommercialOrder" o
    JOIN "MarketCommercialPaymentIntent" i ON i."orderId"=o.id
    LEFT JOIN "MarketCommercialFulfillment" f ON f."orderId"=o.id
    WHERE i."shopId"=${shopId} AND i.state='VERIFIED_PAID' AND i."dispatchState"='CLAIMED' AND i."lastOutcome"='SUCCEEDED'
      AND i."reviewAt" IS NULL AND i."reviewReason" IS NULL AND o.state='FUNDS_CONFIRMED' AND o."paidAt" IS NOT NULL
      AND o."receivingMethod" IN ('PICKUP','EVENT','COURIER')
      AND (f."orderId" IS NULL OR f."prepaymentState"='AWAITING' AND f."checkedAt"<=${cutoff})
      AND NOT EXISTS(SELECT 1 FROM "MarketCommercialHandover" h2 WHERE h2."orderId"=o.id)
      AND NOT EXISTS(SELECT 1 FROM "MarketCommercialRefundIntent" r2 WHERE r2."orderId"=o.id AND r2.kind='PRE_ISSUE_FULL')
      ${cursor(Prisma.sql`o."createdAt"`,Prisma.sql`o.id`)}
    ORDER BY o."createdAt",o.id LIMIT 1`;
  if(lane==='handover')return Prisma.sql`
    SELECT h.id,h."orderId",h."issuedAt" AS "position" FROM "MarketCommercialHandover" h
    JOIN "MarketCommercialPaymentIntent" i ON i."orderId"=h."orderId"
    WHERE i."shopId"=${shopId} AND h."fiscalState" IN ('CLAIMED','AWAITING')
      AND h."dispatchUntil"<=${now} AND (h."observedAt" IS NULL OR h."observedAt"<=${cutoff})
      ${cursor(Prisma.sql`h."issuedAt"`,Prisma.sql`h.id`)}
    ORDER BY h."issuedAt",h.id LIMIT 1`;
  return Prisma.sql`
    SELECT r.id,r."orderId",r."createdAt" AS "position" FROM "MarketCommercialRefundIntent" r
    JOIN "MarketCommercialPaymentIntent" i ON i."orderId"=r."orderId"
    WHERE i."shopId"=${shopId} AND r.state IN ('CLAIMED','AWAITING')
      AND r."dispatchUntil"<=${now} AND (r."observedAt" IS NULL OR r."observedAt"<=${cutoff})
      ${cursor(Prisma.sql`r."createdAt"`,Prisma.sql`r.id`)}
    ORDER BY r."createdAt",r.id LIMIT 1`;
}
