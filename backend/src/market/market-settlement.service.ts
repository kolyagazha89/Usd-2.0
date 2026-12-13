import {ForbiddenException,Injectable} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {requireMarketSandbox} from './market-sandbox.service';
import {settlementRange,settlementTotals} from './market-settlement-policy';

type Actor=AuthenticatedRequest['user'];
type Row={date:string;approved:number;declined:number;grossMinor:bigint;refunds:number;refundMinor:bigint};
const zero=(value:bigint)=>Number(value);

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
     0 AS refunds,0 AS credit
    FROM "MarketSandboxPaymentEvent" p
    WHERE p."createdAt">=${scope.start} AND p."createdAt"<${scope.stop} AND p.currency='RUB'
    UNION ALL
    SELECT (r."resolvedAt" AT TIME ZONE 'Europe/Moscow')::date,0,0,0,1,r."creditMinor"
    FROM "MarketSandboxReturn" r JOIN "MarketOrder" o ON o.id=r."orderId"
    WHERE r."resolvedAt">=${scope.start} AND r."resolvedAt"<${scope.stop} AND r.state='TEST_REFUNDED' AND o.currency='RUB'
   )
   SELECT to_char(d,'YYYY-MM-DD') AS date,sum(approved)::int AS approved,sum(declined)::int AS declined,
    sum(gross)::bigint AS "grossMinor",sum(refunds)::int AS refunds,sum(credit)::bigint AS "refundMinor"
   FROM events GROUP BY d ORDER BY d DESC
  `);
  const daily=rows.map(({grossMinor,refundMinor,...day})=>({...day,grossMinor:zero(grossMinor),refundMinor:zero(refundMinor)}));
  return {from:scope.from,to:scope.to,days:scope.days,currency:'RUB',timeZone:'Europe/Moscow',simulation:true,daily,totals:settlementTotals(daily)};
 }
 async export(actor:Actor,from?:string,to?:string){
  const report=await this.report(actor,from,to);
  const format=(minor:number)=> (minor/100).toFixed(2).replace('.',',');
  const csv=['Дата (МСК);Одобрено (тест);Отклонено (тест);Оплаты (тест), руб.;Возвраты (тест);Возвраты (тест), руб.;Разница (тест), руб.',
   ...report.daily.map(row=>[row.date,row.approved,row.declined,format(row.grossMinor),row.refunds,format(row.refundMinor),format(row.grossMinor-row.refundMinor)].join(';'))
  ].join('\r\n')+'\r\n';
  return {csv,from:report.from,to:report.to,rows:report.daily.length,simulation:true};
 }
}
