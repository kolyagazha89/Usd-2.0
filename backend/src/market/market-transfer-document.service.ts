import {randomUUID} from 'node:crypto';
import {BadRequestException,ConflictException,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import {isUUID} from 'class-validator';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey,marketPage} from './market-reservation.service';
import {warehouseAdmin,type WarehouseMode,realStockEnabled} from './market-stock-access';
import {assertOrdinaryStockHasNoMarkedUnits} from './market-marking-policy';
import {type MarketTransferDocumentDto,type MarketTransferOperationDto,TRANSFER_DOCUMENT_MAX_LINES} from './market-transfer-document.dto';
type Actor=AuthenticatedRequest['user'];
type Tx=Prisma.TransactionClient;
type Balance={id:string;onHand:number;reserved:number};
const documentSelect={
 id:true,fromId:true,toId:true,createdAt:true,from:{select:{name:true}},to:{select:{name:true}},
 lines:{orderBy:{position:'asc'},select:{id:true,skuId:true,sentQuantity:true,sku:{select:{code:true,variant:true,product:{select:{title:true}}}}}},
} as const satisfies Prisma.MarketTransferDocumentSelect;
const operationSelect={
 id:true,documentId:true,kind:true,reason:true,sequence:true,createdAt:true,document:{select:{fromId:true,toId:true}},
 lines:{orderBy:{line:{position:'asc'}},select:{lineId:true,quantity:true,remainingAfter:true,movementId:true,line:{select:{skuId:true}}}},
} as const satisfies Prisma.MarketTransferOperationSelect;
type Document=Prisma.MarketTransferDocumentGetPayload<{select:typeof documentSelect}>;
type Operation=Prisma.MarketTransferOperationGetPayload<{select:typeof operationSelect}>;
type Totals={lineId:string;received:number;returned:number};
export const canDispatchDocument=(mode:WarehouseMode='sandbox')=>mode==='stock'?realStockEnabled():process.env.USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED==='true';
function meta(input:{requestKey:string;reason:string}){
 const reason=typeof input.reason==='string'?input.reason.trim():'';
 if(!reason||reason.length>240||[...reason].some(c=>{const code=c.codePointAt(0)??0;return code<32||code===127;}))
  throw new BadRequestException('Укажите короткую причину перемещения.');
 if(!isUUID(input.requestKey,'4'))throw new BadRequestException('Некорректный ключ операции.');
 return {requestKey:input.requestKey.toLowerCase(),reason};
}
function requested<T>(lines:T[],key:(line:T)=>string,units:(line:T)=>number){
 if(!Array.isArray(lines)||lines.length<1||lines.length>TRANSFER_DOCUMENT_MAX_LINES)throw new BadRequestException('Укажите от 1 до 20 позиций.');
 const out=lines.map((l,position)=>{
  const quantity=l&&units(l);
  if(!Number.isInteger(quantity)||quantity<1||quantity>1_000_000)throw new BadRequestException('Проверьте количество в каждой позиции.');
  return {key:marketKey(key(l)),quantity,position};
 });
 if(new Set(out.map(l=>l.key)).size!==out.length)throw new BadRequestException('Один вариант товара можно указать только один раз.');
 return out;
}
type Requested=ReturnType<typeof requested>;
function sameLines(lines:Requested,saved:{key:string;quantity:number}[]){
 const map=new Map(saved.map(l=>[l.key,l.quantity]));
 return lines.length===saved.length&&lines.every(l=>map.get(l.key)===l.quantity);
}
function display({lines,document,...header}:Operation){
 return {...header,...document,lines:lines.map(({line,...event})=>({...event,skuId:line.skuId}))};
}
function remaining(line:Document['lines'][number],totals:Map<string,Totals>){
 const {received,returned}=totals.get(line.id)??{received:0,returned:0};
 return {received,returned,remaining:line.sentQuantity-received-returned};
}
function view({lines,...doc}:Document,totals:Map<string,Totals>){
 const items=lines.map(line=>({...line,...remaining(line,totals)}));
 const sum=items.reduce((all,l)=>({sent:all.sent+l.sentQuantity,received:all.received+l.received,returned:all.returned+l.returned,
  remaining:all.remaining+l.remaining}),{sent:0,received:0,returned:0,remaining:0});
 return {...doc,lines:items,totals:sum,state:sum.remaining===0?'CLOSED':sum.remaining===sum.sent?'IN_TRANSIT':'PARTIAL',
  outcome:sum.remaining===0?(sum.received===0?'RETURNED':sum.returned===0?'RECEIVED':'MIXED'):null};
}

export type TransferMarkScope={kind:'DISPATCH'|'RECEIVE'|'RETURN';warehouseId:string;rows:{key:string;skuId:string;quantity:number;lineId?:string}[]};
// Trusted internal marked writer; no controller supplies this collaborator.
export type MarkedTransferWriter={
 begin(tx:Tx):Promise<void>;
 before(tx:Tx,scope:TransferMarkScope):Promise<void>;
 replay(tx:Tx,operationId:string):Promise<void>;
 record(tx:Tx,entry:{kind:'DISPATCH'|'RECEIVE'|'RETURN';lineId:string;movementId:string;inventoryId:string;quantity:number}):Promise<void>;
};

@Injectable()
export class MarketTransferDocumentService {
 constructor(private readonly db:PrismaService){}

 private async totals(tx:Tx,ids:string[]){
  if(!ids.length)return new Map<string,Totals>();
  const rows=await tx.$queryRaw<Totals[]>`
   SELECT ol."lineId",COALESCE(SUM(ol.quantity) FILTER (WHERE op.kind='RECEIVE'),0)::int AS received,
     COALESCE(SUM(ol.quantity) FILTER (WHERE op.kind='RETURN'),0)::int AS returned
   FROM "MarketTransferOperationLine" ol JOIN "MarketTransferOperation" op ON op.id=ol."operationId"
   WHERE ol."documentId" IN (${Prisma.join(ids)}) GROUP BY ol."lineId"`;
  return new Map(rows.map(r=>[r.lineId,r]));
 }

 async queue(actor:Actor,page?:string,open?:string,mode:WarehouseMode='sandbox'){
  warehouseAdmin(actor,mode);
  if(open!==undefined&&open!=='1')throw new BadRequestException('Некорректный фильтр накладных.');
  const at=marketPage(page),limit=12;
  return this.db.$transaction(async tx=>{
   // Filter before paging so a worker can find open shipments older than the first history page.
   const filter=open?Prisma.sql`WHERE EXISTS (
    SELECT 1 FROM "MarketTransferDocumentLine" l WHERE l."documentId"=d.id AND l."sentQuantity">(
     SELECT COALESCE(SUM(ol.quantity),0)
     FROM "MarketTransferOperationLine" ol JOIN "MarketTransferOperation" o ON o.id=ol."operationId"
     WHERE ol."lineId"=l.id AND ol."documentId"=d.id AND o.kind IN ('RECEIVE','RETURN')
    )
   )`:Prisma.empty;
   const pageIds=await tx.$queryRaw<{id:string}[]>`
    SELECT d.id FROM "MarketTransferDocument" d ${filter} ORDER BY d."createdAt" DESC,d.id DESC
    LIMIT ${limit+1} OFFSET ${at*limit}`;
   const ids=pageIds.slice(0,limit).map(r=>r.id);
   const docs=await tx.marketTransferDocument.findMany({where:{id:{in:ids}},select:documentSelect,orderBy:[{createdAt:'desc'},{id:'desc'}]});
   const sums=await this.totals(tx,ids);
   return {items:docs.map(doc=>view(doc,sums)),hasMore:pageIds.length>limit&&at<99,dispatchEnabled:canDispatchDocument(mode)};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async detail(actor:Actor,id:string,page?:string,mode:WarehouseMode='sandbox'){
  warehouseAdmin(actor,mode);id=marketKey(id);
  const at=marketPage(page),limit=20;
  return this.db.$transaction(async tx=>{
   const doc=await tx.marketTransferDocument.findUnique({where:{id},select:documentSelect});
   if(!doc)throw new NotFoundException('Накладная не найдена.');
   const totals=await this.totals(tx,[id]);
   const operations=await tx.marketTransferOperation.findMany({where:{documentId:id},select:operationSelect,
    orderBy:{sequence:'desc'},take:limit+1,skip:at*limit});
   return {...view(doc,totals),operations:operations.slice(0,limit).map(display),hasMore:operations.length>limit&&at<99};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }

 private async write<T>(requestKey:string,run:(tx:Tx)=>Promise<T>){
  try{
   return await this.db.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(18043,hashtext(${requestKey}))`;
    return run(tx);
   },{timeout:20_000});
  }catch(error){
   if(error instanceof Prisma.PrismaClientKnownRequestError&&
    (['P2034','P2028'].includes(error.code)||error.code==='P2010'&&['40P01','40001'].includes(String(error.meta?.code))))
    throw new ServiceUnavailableException('Ответ на проведение не получен. Повторите с теми же данными, чтобы не создать дубль.');
   throw error;
  }
 }

 private async record(tx:Tx,actor:Actor,documentId:string,kind:'DISPATCH'|'RECEIVE'|'RETURN',data:{requestKey:string;reason:string},
   entries:{lineId:string;quantity:number;remainingAfter:number;balance:Balance}[],marked?:MarkedTransferWriter){
  // A row lock on the document orders physical events, not transaction start timestamps.
  const prior=kind==='DISPATCH'?null:await tx.marketTransferOperation.findFirst({where:{documentId},orderBy:{sequence:'desc'},select:{sequence:true}});
  const operation=await tx.marketTransferOperation.create({data:{...data,documentId,kind,sequence:(prior?.sequence??-1)+1},select:{id:true}});
  const movementKind=kind==='DISPATCH'?'TRANSFER_OUT':kind==='RECEIVE'?'TRANSFER_IN':'TRANSFER_RETURN';
  for(const entry of entries){
   const {balance,lineId,quantity,remainingAfter}=entry;
   const movement=await tx.marketStockMovement.create({data:{inventoryId:balance.id,kind:movementKind,reason:data.reason,
    actorUserId:actor.sub,onHandDelta:kind==='DISPATCH'?-quantity:quantity,onHandAfter:balance.onHand,reservedAfter:balance.reserved},
    select:{id:true}});
   await tx.marketTransferOperationLine.create({data:{operationId:operation.id,documentId,lineId,quantity,remainingAfter,movementId:movement.id}});
   if(marked)await marked.record(tx,{kind,lineId,movementId:movement.id,inventoryId:balance.id,quantity});
  }
  return display(await tx.marketTransferOperation.findUniqueOrThrow({where:{id:operation.id},select:operationSelect}));
 }

 async dispatch(actor:Actor,input:MarketTransferDocumentDto,mode:WarehouseMode='sandbox',marked?:MarkedTransferWriter){
  warehouseAdmin(actor,mode);if(marked&&mode!=='stock')throw new NotFoundException('Поштучное перемещение доступно только на рабочем складе.');
  const route={fromId:marketKey(input.fromId),toId:marketKey(input.toId)},data=meta(input);
  if(route.fromId===route.toId)throw new BadRequestException('Укажите разные склады отправления и назначения.');
  const lines=requested(input.lines,l=>l.skuId,l=>l.quantity);
  return this.write(data.requestKey,async tx=>{
   if(marked)await marked.begin(tx);
   const previous=await tx.marketTransferOperation.findUnique({where:{requestKey:data.requestKey},select:operationSelect});
   if(previous){
    if(previous.kind==='DISPATCH'&&previous.reason===data.reason&&previous.document.fromId===route.fromId&&previous.document.toId===route.toId
      &&sameLines(lines,previous.lines.map(l=>({key:l.line.skuId,quantity:l.quantity})))){
     if(marked)await marked.replay(tx,previous.id);
     else if(await tx.marketMarkedTransferEvent.findFirst({where:{operationLine:{operationId:previous.id}},select:{unitId:true}}))throw new ConflictException('Для повтора используйте поштучное перемещение.');
     return display(previous);
    }
    throw new ConflictException('Ключ уже использован для другой операции.');
   }
   if(!canDispatchDocument(mode))throw new NotFoundException('Новые накладные отключены.');
   const points=await tx.$queryRaw<{id:string}[]>`
    SELECT "id" FROM "MarketWarehouse" WHERE "id" IN (${route.fromId},${route.toId}) AND "isActive" ORDER BY "id" FOR SHARE`;
   if(points.length!==2)throw new NotFoundException('Обе точки должны быть активны.');
   if(marked){
    const products=await tx.marketSku.findMany({where:{id:{in:lines.map(l=>l.key)}},select:{productId:true}});
    const ids=[...new Set(products.map(row=>row.productId))].sort();
    if(ids.length)await tx.$queryRaw`SELECT id FROM "MarketProduct" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR SHARE`;
   }
   const skus=await tx.$queryRaw<{id:string}[]>`
    SELECT "id" FROM "MarketSku" WHERE "id" IN (${Prisma.join(lines.map(l=>l.key))}) AND "isActive" ORDER BY "id" FOR SHARE`;
   if(skus.length!==lines.length)throw new NotFoundException('Один из вариантов товара больше недоступен.');
   if(marked)await marked.before(tx,{kind:'DISPATCH',warehouseId:route.fromId,rows:lines.map(l=>({key:l.key,skuId:l.key,quantity:l.quantity}))});
   else await assertOrdinaryStockHasNoMarkedUnits(tx,lines.map(l=>l.key));
   const doc=await tx.marketTransferDocument.create({data:route,select:{id:true}});
   const entries=[];
   // Match the canonical SKU order used by other multi-item stock writers.
   for(const {key:skuId,position,quantity} of [...lines].sort((a,b)=>a.key<b.key?-1:1)){
    const [balance]=await tx.$queryRaw<Balance[]>`
     UPDATE "MarketInventory" SET "onHand"="onHand"-${quantity},
      "updatedAt"=GREATEST(clock_timestamp(),"updatedAt"+INTERVAL '1 millisecond')
     WHERE "warehouseId"=${route.fromId} AND "skuId"=${skuId} AND "onHand"-"reserved">=${quantity}
     RETURNING "id","onHand","reserved"`;
    if(!balance)throw new ConflictException('Доступного остатка не хватает. Накладная не проведена.');
    const {id:lineId}=await tx.marketTransferDocumentLine.create({data:{skuId,documentId:doc.id,position,sentQuantity:quantity},select:{id:true}});
    entries.push({lineId,quantity,remainingAfter:quantity,balance});
   }
   return this.record(tx,actor,doc.id,'DISPATCH',data,entries,marked);
  });
 }

 async postOperation(actor:Actor,id:string,input:MarketTransferOperationDto,mode:WarehouseMode='sandbox',marked?:MarkedTransferWriter){
  warehouseAdmin(actor,mode);if(marked&&mode!=='stock')throw new NotFoundException('Поштучное перемещение доступно только на рабочем складе.');id=marketKey(id);
  const kind=input.kind,data=meta(input);
  if(kind!=='RECEIVE'&&kind!=='RETURN')throw new BadRequestException('Выберите приёмку или физический возврат.');
  const lines=requested(input.lines,l=>l.lineId,l=>l.quantity);
  return this.write(data.requestKey,async tx=>{
   if(marked)await marked.begin(tx);
   const previous=await tx.marketTransferOperation.findUnique({where:{requestKey:data.requestKey},select:operationSelect});
   if(previous){
    if(previous.kind===kind&&previous.reason===data.reason&&previous.documentId===id
      &&sameLines(lines,previous.lines.map(l=>({key:l.lineId,quantity:l.quantity})))){
     if(marked)await marked.replay(tx,previous.id);
     else if(await tx.marketMarkedTransferEvent.findFirst({where:{operationLine:{operationId:previous.id}},select:{unitId:true}}))throw new ConflictException('Для повтора используйте поштучное перемещение.');
     return display(previous);
    }
    throw new ConflictException('Ключ уже использован для другой операции.');
   }
   const locked=await tx.$queryRaw<{id:string}[]>`SELECT "id" FROM "MarketTransferDocument" WHERE "id"=${id} FOR UPDATE`;
   if(!locked.length)throw new NotFoundException('Накладная не найдена.');
   const doc=await tx.marketTransferDocument.findUniqueOrThrow({where:{id},select:documentSelect});
   const totals=await this.totals(tx,[id]);
   const byId=new Map(doc.lines.map(l=>[l.id,l]));
   const work=lines.map(({key,quantity})=>{
    const line=byId.get(key);
    if(!line)throw new BadRequestException('Позиция не принадлежит этой накладной.');
    const left=remaining(line,totals).remaining;
    if(quantity>left)throw new ConflictException('В пути осталось меньше, чем указано. Обновите накладную.');
    return {skuId:line.skuId,lineId:line.id,quantity,remainingAfter:left-quantity};
   }).sort((a,b)=>a.skuId<b.skuId?-1:1);
   // Physical returns may be posted to a now-inactive source; this does not relist it on the public store.
   const warehouse=kind==='RETURN'?doc.fromId:doc.toId;
   const ids=work.map(row=>row.skuId);
   if(marked){
    const products=await tx.marketSku.findMany({where:{id:{in:ids}},select:{productId:true}});
    const productIds=[...new Set(products.map(row=>row.productId))].sort();
    if(productIds.length)await tx.$queryRaw`SELECT id FROM "MarketProduct" WHERE id IN (${Prisma.join(productIds)}) ORDER BY id FOR SHARE`;
   }
   await tx.$queryRaw`SELECT id FROM "MarketSku" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR SHARE`;
   if(marked)await marked.before(tx,{kind,warehouseId:warehouse,rows:work.map(row=>({key:row.lineId,...row}))});
   else await assertOrdinaryStockHasNoMarkedUnits(tx,ids);
   const entries=[];
   for(const line of work){
    const [balance]=await tx.$queryRaw<Balance[]>`
     INSERT INTO "MarketInventory" ("id","skuId","warehouseId","onHand","reserved","updatedAt")
      VALUES (${randomUUID()},${line.skuId},${warehouse},${line.quantity},0,clock_timestamp())
     ON CONFLICT ("skuId","warehouseId") DO UPDATE SET
      "onHand"="MarketInventory"."onHand"+EXCLUDED."onHand",
      "updatedAt"=GREATEST(clock_timestamp(),"MarketInventory"."updatedAt"+INTERVAL '1 millisecond')
     WHERE "MarketInventory"."onHand"<=1000000-EXCLUDED."onHand"
     RETURNING "id","onHand","reserved"`;
    if(!balance)throw new ConflictException('Лимит хранения превышен. Товар остался в пути.');
    entries.push({...line,balance});
   }
   return this.record(tx,actor,id,kind,data,entries,marked);
  });
 }
}
