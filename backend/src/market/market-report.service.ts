import {BadRequestException,Injectable} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import type {MarketMovementKind} from '../generated/prisma/enums';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey,marketPage} from './market-reservation.service';
import {warehouseAdmin,type WarehouseMode} from './market-stock-access';
import {csvCell,stockReportFilter} from './market-report-policy';
import {settlementRange} from './market-settlement-policy';

type Actor=AuthenticatedRequest['user'];
type Row={skuId:string;warehouseId:string;code:string;title:string;variant:string;warehouse:string;active:boolean;
 onHand:number;reserved:number;available:number;quarantine:number;incoming:number};
type Totals={rows:number;onHand:number;reserved:number;available:number;quarantine:number;incoming:number};
const pageSize=30,exportLimit=2500;

function base(warehouseId:string|null,low:number|null){
 return Prisma.sql`WITH transfer_remaining AS (
  SELECT "skuId","toId" AS "warehouseId",quantity::bigint AS incoming
  FROM "MarketTransfer" WHERE state='IN_TRANSIT'
  UNION ALL
  SELECT l."skuId",d."toId",l."sentQuantity"-COALESCE(SUM(ol.quantity) FILTER (WHERE op.kind IN ('RECEIVE','RETURN')),0)
  FROM "MarketTransferDocumentLine" l JOIN "MarketTransferDocument" d ON d.id=l."documentId"
  LEFT JOIN "MarketTransferOperationLine" ol ON ol."lineId"=l.id AND ol."documentId"=d.id
  LEFT JOIN "MarketTransferOperation" op ON op.id=ol."operationId"
  GROUP BY l.id,l."skuId",d."toId",l."sentQuantity"
 ), transit AS (
  SELECT "skuId","warehouseId",SUM(incoming)::double precision AS incoming
  FROM transfer_remaining WHERE incoming>0 GROUP BY "skuId","warehouseId"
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
   coalesce(quarantine.quantity,0)::int AS quarantine,coalesce(transit.incoming,0)::double precision AS incoming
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
const operationLabels={
 ADJUSTMENT:'Ручная корректировка',RESERVE:'В резерв',RELEASE:'Освобождение резерва',
 ISSUE:'Выдача',QUARANTINE:'Возврат в карантин',RETURN_RESTOCK:'Возврат на полку',RETURN_SCRAP:'Списание возврата',
 TRANSFER_OUT:'Отправка на точку',TRANSFER_IN:'Приёмка с другой точки',TRANSFER_RETURN:'Возврат перемещения',
 LOT_RECEIVE:'Приход партии',CYCLE_COUNT:'Сверка инвентаризации',COURIER_SEND:'Передача в доставку',
 OFFLINE_ISSUE:'Выдача с автономного терминала',
} satisfies Record<MarketMovementKind,string>;
const writeoffKind={id:'WRITE_OFF',label:'Списание со склада'} as const;
const movementSelect={
 id:true,kind:true,createdAt:true,reason:true,onHandDelta:true,reservedDelta:true,quarantineDelta:true,
 onHandAfter:true,reservedAfter:true,actor:{select:{name:true}},transferOperationLine:{select:{operationId:true,documentId:true}},
 writeoffLine:{select:{documentId:true,title:true,variant:true,skuCode:true,document:{select:{actorLabel:true,warehouseName:true}}}},
 inventory:{select:{warehouse:{select:{name:true}},sku:{select:{code:true,variant:true,product:{select:{title:true}}}}}},
} satisfies Prisma.MarketStockMovementSelect;
type Movement=Prisma.MarketStockMovementGetPayload<{select:typeof movementSelect}>;
export type MovementFilter={from?:string;to?:string;warehouse?:string;sku?:string;kind?:string;page?:string};
const moscowClock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'medium'});
function journalFilter(input:MovementFilter){
 const range=settlementRange(input.from,input.to),warehouse=input.warehouse?marketKey(input.warehouse):null;
 if(input.sku!==undefined&&(typeof input.sku!=='string'||!/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(input.sku)))
  throw new BadRequestException('Укажите точный артикул варианта.');
 if(input.kind!==undefined&&(typeof input.kind!=='string'||input.kind!==writeoffKind.id&&!Object.hasOwn(operationLabels,input.kind)))
  throw new BadRequestException('Выберите тип движения.');
 const where:Prisma.MarketStockMovementWhereInput={
  createdAt:{gte:range.start,lt:range.stop},
  ...(warehouse||input.sku?{inventory:{...(warehouse?{warehouseId:warehouse}:{}),...(input.sku?{sku:{code:input.sku}}:{})}}:{}),
  ...(input.kind===writeoffKind.id?{writeoffLine:{isNot:null}}:
   input.kind==='ADJUSTMENT'?{kind:input.kind,writeoffLine:{is:null}}:
    input.kind?{kind:input.kind as MarketMovementKind}:{}),
 };
 return {where,from:range.from,to:range.to};
}
const latest:Prisma.MarketStockMovementOrderByWithRelationInput[]=[{createdAt:'desc'},{id:'desc'}];
function publicMovement({inventory,actor,kind,transferOperationLine,writeoffLine,...row}:Movement){
 if(writeoffLine)return {...row,kind:writeoffKind.id,label:writeoffKind.label,warehouse:writeoffLine.document.warehouseName,
  title:writeoffLine.title,variant:writeoffLine.variant,code:writeoffLine.skuCode,operator:writeoffLine.document.actorLabel,
  writeoffDocumentId:writeoffLine.documentId};
 return {...row,kind,label:operationLabels[kind],warehouse:inventory.warehouse.name,code:inventory.sku.code,
  variant:inventory.sku.variant,title:inventory.sku.product.title,
  ...(transferOperationLine?{transferDocumentId:transferOperationLine.documentId,transferOperationId:transferOperationLine.operationId}:{}),
  operator:kind==='RESERVE'||kind==='RELEASE'?null:actor?.name??null};
}

@Injectable()
export class MarketReportService{
 constructor(private readonly db:PrismaService){}
 async report(actor:Actor,warehouse?:string,lowAt?:string,page?:string,mode:WarehouseMode='sandbox'){
  warehouseAdmin(actor,mode);const where=warehouse?marketKey(warehouse):null,low=stockReportFilter(lowAt),current=marketPage(page),query=base(where,low);
  return this.db.$transaction(async tx=>{
   const [items,groups]=await Promise.all([
    tx.$queryRaw<Row[]>`${query} ${ordered} LIMIT ${pageSize+1} OFFSET ${current*pageSize}`,
    tx.$queryRaw<Totals[]>`SELECT count(*)::int AS rows,coalesce(sum("onHand"),0)::double precision AS "onHand",
     coalesce(sum(reserved),0)::double precision AS reserved,coalesce(sum(available),0)::double precision AS available,
     coalesce(sum(quarantine),0)::double precision AS quarantine,coalesce(sum(incoming),0)::double precision AS incoming
     FROM (${query}) report`,
   ]);
   return {items:items.slice(0,pageSize),summary:groups[0],hasMore:items.length>pageSize&&current<99,simulation:mode==='sandbox'};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async export(actor:Actor,warehouse?:string,lowAt?:string,mode:WarehouseMode='sandbox'){
  warehouseAdmin(actor,mode);const query=base(warehouse?marketKey(warehouse):null,stockReportFilter(lowAt));
  const items=await this.db.$queryRaw<Row[]>`${query} ${ordered} LIMIT ${exportLimit+1}`;
  const header=['Точка','Товар','Вариант','SKU','Статус','На полке','В резерве','Доступно','В карантине','В пути к точке'];
  const rows=items.slice(0,exportLimit).map(row=>[row.warehouse,row.title,row.variant,row.code,row.active?'Активен':'Скрыт',
   row.onHand,row.reserved,row.available,row.quarantine,row.incoming]);
  return {csv:[header,...rows].map(row=>row.map(csvCell).join(';')).join('\r\n')+'\r\n',rows:rows.length,truncated:items.length>exportLimit,simulation:mode==='sandbox'};
 }
 async journal(actor:Actor,input:MovementFilter,mode:WarehouseMode='sandbox'){
  warehouseAdmin(actor,mode);const {where,from,to}=journalFilter(input),page=marketPage(input.page);
  const items=await this.db.marketStockMovement.findMany({where,select:movementSelect,orderBy:latest,take:pageSize+1,skip:page*pageSize});
  return {from,to,items:items.slice(0,pageSize).map(publicMovement),hasMore:items.length>pageSize&&page<99,
   kinds:[...Object.entries(operationLabels).map(([id,label])=>({id,label})),...(mode==='stock'?[writeoffKind]:[])],timeZone:'Europe/Moscow',simulation:mode==='sandbox'};
 }
 async journalExport(actor:Actor,input:MovementFilter,mode:WarehouseMode='sandbox'){
  warehouseAdmin(actor,mode);const {where,from,to}=journalFilter(input);
  const items=await this.db.marketStockMovement.findMany({where,select:movementSelect,orderBy:latest,take:exportLimit+1});
  const header=['Дата и время (МСК)','Точка','Товар','Вариант','SKU','Операция','Причина','Сотрудник',
   'Изменение на полке','Изменение резерва','Изменение карантина','На полке после','Резерв после'];
  const rows=items.slice(0,exportLimit).map(publicMovement).map(row=>[moscowClock.format(row.createdAt),row.warehouse,row.title,
   row.variant,row.code,row.label,row.reason,row.operator??'',row.onHandDelta,row.reservedDelta,row.quarantineDelta,row.onHandAfter,row.reservedAfter]);
  return {csv:[header,...rows].map(row=>row.map(csvCell).join(';')).join('\r\n')+'\r\n',
   rows:rows.length,truncated:items.length>exportLimit,simulation:mode==='sandbox',from,to};
 }

}
