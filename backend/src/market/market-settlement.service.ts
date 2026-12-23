import {ForbiddenException,Injectable} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {requireMarketSandbox} from './market-sandbox.service';
import {settlementRange,settlementTotals} from './market-settlement-policy';

type Actor=AuthenticatedRequest['user'];
type Row={date:string;approved:number;declined:number;grossMinor:bigint;refunds:number;refundMinor:bigint;cancellations:number;cancelMinor:bigint};
const zero=(value:bigint)=>Number(value);
type Demand={reservations:number;converted:number;awaiting:number;paidOrders:number;knownBuyers:number;repeatBuyers:number};
const proportion=(count:number,total:number)=>total?Math.round(count*1000/total)/10:null;

@Injectable()
export class MarketSettlementService{
 constructor(private readonly db:PrismaService){}
 async report(actor:Actor,from?:string,to?:string){
  requireMarketSandbox();
  if(actor.role!=='ADMIN')throw new ForbiddenException();
  const scope=settlementRange(from,to);
  const rows=await this.db.$queryRaw<Row[]>(Prisma.sql`
   WITH events AS (
    SELECT (p."createdAt" AT TIME ZONE 'Europe/Moscow')::date AS d,
     CASE WHEN p.outcome='APPROVED' THEN 1 ELSE 0 END AS approved,
     CASE WHEN p.outcome='DECLINED' THEN 1 ELSE 0 END AS declined,
     CASE WHEN p.outcome='APPROVED' THEN p."totalMinor" ELSE 0 END AS gross,
     0 AS refunds,0 AS credit,0 AS cancellations,0 AS cancelled
    FROM "MarketSandboxPaymentEvent" p
    WHERE p."createdAt">=${scope.start} AND p."createdAt"<${scope.stop} AND p.currency='RUB'
    UNION ALL
    SELECT (r."resolvedAt" AT TIME ZONE 'Europe/Moscow')::date,0,0,0,1,r."creditMinor",0,0
    FROM "MarketSandboxReturn" r JOIN "MarketOrder" o ON o.id=r."orderId"
    WHERE r."resolvedAt">=${scope.start} AND r."resolvedAt"<${scope.stop} AND r.state='TEST_REFUNDED' AND o.currency='RUB'
    UNION ALL
    SELECT (c."createdAt" AT TIME ZONE 'Europe/Moscow')::date,0,0,0,0,0,1,p."totalMinor"
    FROM "MarketSandboxPaidCancellation" c JOIN "MarketSandboxPaymentEvent" p ON p.id=c."approvalId"
    WHERE c."createdAt">=${scope.start} AND c."createdAt"<${scope.stop} AND p.currency='RUB' AND p.outcome='APPROVED'
   )
   SELECT to_char(d,'YYYY-MM-DD') AS date,sum(approved)::int AS approved,sum(declined)::int AS declined,
    sum(gross)::bigint AS "grossMinor",sum(refunds)::int AS refunds,sum(credit)::bigint AS "refundMinor",sum(cancellations)::int AS cancellations,sum(cancelled)::bigint AS "cancelMinor"
   FROM events GROUP BY d ORDER BY d DESC
  `);
  const daily=rows.map(({grossMinor,refundMinor,cancelMinor,...day})=>({...day,grossMinor:zero(grossMinor),refundMinor:zero(refundMinor),cancelMinor:zero(cancelMinor)}));
  return {from:scope.from,to:scope.to,days:scope.days,currency:'RUB',timeZone:'Europe/Moscow',simulation:true,daily,totals:settlementTotals(daily)};
 }
 async demand(actor:Actor,from?:string,to?:string){
  requireMarketSandbox();
  if(actor.role!=='ADMIN')throw new ForbiddenException();
  const now=new Date(),scope=settlementRange(from,to,now),cutoff=new Date(Math.min(now.getTime(),scope.stop.getTime()));
  const [counts]=await this.db.$queryRaw<Demand[]>(Prisma.sql`
   WITH successful AS (
    SELECT o.id,o."userId",min(p."createdAt") AS paid_at
    FROM "MarketOrder" o JOIN "MarketSandboxCheckout" c ON c."orderId"=o.id
    JOIN "MarketSandboxPaymentEvent" p ON p."checkoutId"=c.id
    WHERE o.currency='RUB' AND c.currency='RUB' AND p.currency='RUB'
     AND p.outcome='APPROVED' AND p."createdAt"<${cutoff}
    GROUP BY o.id,o."userId"
   ), order_cohort AS (
    SELECT count(*)::int AS reservations,count(s.id)::int AS converted,
     (count(*) FILTER(WHERE s.id IS NULL AND (o."closedAt" IS NULL OR o."closedAt">=${cutoff})
      AND o."expiresAt">=${cutoff}))::int AS awaiting
    FROM "MarketOrder" o LEFT JOIN successful s ON s.id=o.id
    WHERE o.currency='RUB' AND o."createdAt">=${scope.start} AND o."createdAt"<${cutoff}
   ), period_paid AS (
    SELECT id,"userId" FROM successful WHERE paid_at>=${scope.start}
   ), tracked AS (
    SELECT DISTINCT "userId" FROM period_paid WHERE "userId" IS NOT NULL
   ), history AS (
    SELECT t."userId",count(*) AS times FROM tracked t JOIN successful s ON s."userId"=t."userId" GROUP BY t."userId"
   )
   SELECT cohort.*,(SELECT count(*)::int FROM period_paid) AS "paidOrders",
    (SELECT count(*)::int FROM history) AS "knownBuyers",
    (SELECT count(*)::int FROM history WHERE times>1) AS "repeatBuyers" FROM order_cohort cohort
  `);
  return {from:scope.from,to:scope.to,timeZone:'Europe/Moscow',simulation:true,...counts,
   conversionPct:proportion(counts.converted,counts.reservations),repeatPct:proportion(counts.repeatBuyers,counts.knownBuyers)};
 }
 async export(actor:Actor,from?:string,to?:string){
  const report=await this.report(actor,from,to);
  const format=(minor:number)=> (minor/100).toFixed(2).replace('.',',');
  const csv=['Дата (МСК);Одобрено (тест);Отклонено (тест);Оплаты (тест), руб.;Возвраты (тест);Возвраты (тест), руб.;Отмены до отгрузки;Отмены до отгрузки (тест), руб.;Разница (тест), руб.',
   ...report.daily.map(row=>[row.date,row.approved,row.declined,format(row.grossMinor),row.refunds,format(row.refundMinor),row.cancellations,format(row.cancelMinor),format(row.grossMinor-row.refundMinor-row.cancelMinor)].join(';'))
  ].join('\r\n')+'\r\n';
  return {csv,from:report.from,to:report.to,rows:report.daily.length,simulation:true};
 }
}
