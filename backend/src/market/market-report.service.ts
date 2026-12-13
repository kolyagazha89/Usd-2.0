import {ForbiddenException,Injectable} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey,marketPage} from './market-reservation.service';
import {requireMarketSandbox} from './market-sandbox.service';
import {csvCell,stockReportFilter} from './market-report-policy';

type Actor=AuthenticatedRequest['user'];
type Row={skuId:string;warehouseId:string;code:string;title:string;variant:string;warehouse:string;active:boolean;
 onHand:number;reserved:number;available:number;quarantine:number;incoming:number};
type Totals={rows:number;onHand:number;reserved:number;available:number;quarantine:number;incoming:number};
const pageSize=30,exportLimit=2500;

function admin(actor:Actor){requireMarketSandbox();if(actor.role!=='ADMIN')throw new ForbiddenException();}
function base(warehouseId:string|null,low:number|null){
 return Prisma.sql`WITH transit AS (
  SELECT "skuId","toId" AS "warehouseId",sum(quantity)::int AS incoming
  FROM "MarketTransfer" WHERE state='IN_TRANSIT' GROUP BY "skuId","toId"
 ), quarantine AS (
  SELECT "inventoryId",sum("quarantineDelta")::int AS quantity
  FROM "MarketStockMovement" WHERE "quarantineDelta"<>0 GROUP BY "inventoryId"
 ), keys AS (
  SELECT "skuId","warehouseId" FROM "MarketInventory" UNION SELECT "skuId","warehouseId" FROM transit
 ), sums AS (
  SELECT sku.id AS "skuId", wh.id AS "warehouseId",sku.code,sku.variant,product.title,wh.name AS warehouse,
   sku."isActive" AND product."isActive" AND wh."isActive" AS active,
   coalesce(stock."onHand",0)::int AS "onHand",coalesce(stock.reserved,0)::int AS reserved,
   (coalesce(stock."onHand",0)-coalesce(stock.reserved,0))::int AS available,
   coalesce(quarantine.quantity,0)::int AS quarantine,coalesce(transit.incoming,0)::int AS incoming
  FROM keys JOIN "MarketSku" sku ON sku.id=keys."skuId" JOIN "MarketProduct" product ON product.id=sku."productId"
   JOIN "MarketWarehouse" wh ON wh.id=keys."warehouseId"
   LEFT JOIN "MarketInventory" stock ON stock."skuId"=keys."skuId" AND stock."warehouseId"=keys."warehouseId"
   LEFT JOIN quarantine ON quarantine."inventoryId"=stock.id
   LEFT JOIN transit ON transit."skuId"=keys."skuId" AND transit."warehouseId"=keys."warehouseId"
   ${warehouseId?Prisma.sql`WHERE wh.id=${warehouseId}`:Prisma.empty}
 )
 SELECT * FROM sums ${low!==null?Prisma.sql`WHERE active=true AND available<=${low}`:Prisma.empty}`;
}
const ordered=Prisma.sql`ORDER BY warehouse,title,code,"skuId","warehouseId"`;
@Injectable()
export class MarketReportService{
 constructor(private readonly db:PrismaService){}
 async report(actor:Actor,warehouse?:string,lowAt?:string,page?:string){
  admin(actor);const where=warehouse?marketKey(warehouse):null,low=stockReportFilter(lowAt),current=marketPage(page),query=base(where,low);
  return this.db.$transaction(async tx=>{
   const [items,groups]=await Promise.all([
    tx.$queryRaw<Row[]>`${query} ${ordered} LIMIT ${pageSize+1} OFFSET ${current*pageSize}`,
    tx.$queryRaw<Totals[]>`SELECT count(*)::int AS rows,coalesce(sum("onHand"),0)::double precision AS "onHand",
     coalesce(sum(reserved),0)::double precision AS reserved,coalesce(sum(available),0)::double precision AS available,
     coalesce(sum(quarantine),0)::double precision AS quarantine,coalesce(sum(incoming),0)::double precision AS incoming
     FROM (${query}) report`,
   ]);
   return {items:items.slice(0,pageSize),summary:groups[0],hasMore:items.length>pageSize&&current<99,simulation:true};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async export(actor:Actor,warehouse?:string,lowAt?:string){
  admin(actor);const query=base(warehouse?marketKey(warehouse):null,stockReportFilter(lowAt));
  const items=await this.db.$queryRaw<Row[]>`${query} ${ordered} LIMIT ${exportLimit+1}`;
  const header=['Точка','Товар','Вариант','SKU','Статус','На полке','В резерве','Доступно','В карантине','В пути к точке'];
  const rows=items.slice(0,exportLimit).map(row=>[row.warehouse,row.title,row.variant,row.code,row.active?'Активен':'Скрыт',
   row.onHand,row.reserved,row.available,row.quarantine,row.incoming]);
  return {csv:[header,...rows].map(row=>row.map(csvCell).join(';')).join('\r\n')+'\r\n',rows:rows.length,truncated:items.length>exportLimit,simulation:true};
 }
}
