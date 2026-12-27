import {assertOrdinaryStockHasNoMarkedUnits} from './market-marking-policy';
import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import {isUUID} from 'class-validator';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey,marketPage} from './market-reservation.service';
import {warehouseAdmin} from './market-stock-access';
import {frozenSkuVariant} from './market-sku-attributes';
import {type MarketWriteoffDto,WRITEOFF_MAX_LINES,WRITEOFF_MAX_QUANTITY} from './market-writeoff.dto';

type Actor=AuthenticatedRequest['user'];
type Balance={id:string;onHand:number;reserved:number};
type Sku={id:string;code:string;variant:string;size:string|null;color:string|null;title:string};
const limit=12;
const documentSelect={
 id:true,warehouseId:true,warehouseName:true,actorLabel:true,reason:true,createdAt:true,
 lines:{orderBy:{position:'asc'},select:{skuId:true,skuCode:true,title:true,variant:true,quantity:true,
  movement:{select:{id:true,onHandAfter:true,reservedAfter:true}}}},
} as const satisfies Prisma.MarketWriteoffDocumentSelect;
type Document=Prisma.MarketWriteoffDocumentGetPayload<{select:typeof documentSelect}>;
const latest=[{createdAt:'desc'},{id:'desc'}] satisfies Prisma.MarketWriteoffDocumentOrderByWithRelationInput[];

function key(value:string){
 if(!isUUID(value,'4'))throw new BadRequestException('Некорректный номер операции.');
 return value.toLowerCase();
}
function normalize(input:MarketWriteoffDto){
 const requestKey=key(input.requestKey),warehouseId=marketKey(input.warehouseId);
 const reason=typeof input.reason==='string'?input.reason.trim():'';
 if(!reason||reason.length>240||[...reason].some(c=>{const code=c.codePointAt(0)!;return code<32||code===127;}))
  throw new BadRequestException('Укажите причину списания одной строкой.');
 if(!Array.isArray(input.lines)||input.lines.length<1||input.lines.length>WRITEOFF_MAX_LINES)throw new BadRequestException('Укажите от 1 до 20 позиций.');
 const lines=input.lines.map((line,position)=>{
  const quantity=line?.quantity;
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>WRITEOFF_MAX_QUANTITY)throw new BadRequestException('Проверьте количество в каждой позиции.');
  return {position,quantity,skuId:marketKey(line.skuId)};
 });
 if(new Set(lines.map(l=>l.skuId)).size!==lines.length)throw new BadRequestException('Один вариант товара можно указать только один раз.');
 return {requestKey,warehouseId,reason,lines};
}
function view({lines,...document}:Document){
 return {...document,totalUnits:lines.reduce((total,row)=>total+row.quantity,0),
  lines:lines.map(({movement,...row})=>({...row,movementId:movement.id,onHandAfter:movement.onHandAfter,reservedAfter:movement.reservedAfter}))};
}
function sameDocument(prior:Document&{actorUserId:string|null},actor:Actor,input:ReturnType<typeof normalize>){
 if(prior.actorUserId!==actor.sub||prior.warehouseId!==input.warehouseId||prior.reason!==input.reason||prior.lines.length!==input.lines.length)return false;
 const quantities=new Map(prior.lines.map(row=>[row.skuId,row.quantity]));
 return input.lines.every(row=>quantities.get(row.skuId)===row.quantity);
}

@Injectable()
export class MarketWriteoffService {
 constructor(private readonly db:PrismaService){}

 private async requireAdmin(actor:Actor){
  warehouseAdmin(actor,'stock');
  if(!await this.db.user.findFirst({where:{id:actor.sub,isActive:true,role:'ADMIN'},select:{id:true}}))throw new ForbiddenException();
 }

 async queue(actor:Actor,page?:string,warehouse?:string){
  await this.requireAdmin(actor);
  const at=marketPage(page),warehouseId=warehouse===undefined?undefined:marketKey(warehouse);
  const rows=await this.db.marketWriteoffDocument.findMany({where:{warehouseId},select:documentSelect,orderBy:latest,take:limit+1,skip:at*limit});
  return {items:rows.slice(0,limit).map(view),hasMore:rows.length>limit&&at<99};
 }

 async detail(actor:Actor,id:string){
  await this.requireAdmin(actor);
  const row=await this.db.marketWriteoffDocument.findUnique({where:{id:marketKey(id)},select:documentSelect});
  if(!row)throw new NotFoundException('Документ списания не найден.');
  return view(row);
 }

 async submitted(actor:Actor,requestKey:string){
  await this.requireAdmin(actor);
  requestKey=key(requestKey);
  // An absent document is not a license to start a new operation after a lost response.
  const row=await this.db.marketWriteoffDocument.findFirst({where:{requestKey,actorUserId:actor.sub},select:documentSelect});
  return {requestKey,document:row?view(row):null};
 }

 async skus(actor:Actor,warehouseId:string,q?:string){
  await this.requireAdmin(actor);
  warehouseId=marketKey(warehouseId);
  if(q!==undefined&&(typeof q!=='string'||q.length>100))throw new BadRequestException('Сократите запрос до 100 символов.');
  const search=(q??'').trim(),like='%'+search.replace(/[\\%_]/g,'\\$&')+'%';
  const rows=await this.db.$queryRaw<(Sku&{available:number})[]>`
   SELECT s.id,s.code,s.variant,s.size,s.color,p.title,(i."onHand"-i.reserved)::int AS available
   FROM "MarketInventory" i JOIN "MarketWarehouse" w ON w.id=i."warehouseId" AND w."isActive"
   JOIN "MarketSku" s ON s.id=i."skuId" JOIN "MarketProduct" p ON p.id=s."productId"
   WHERE i."warehouseId"=${warehouseId} AND i."onHand">i.reserved
    ${search?Prisma.sql`AND (s.code ILIKE ${like} OR s.variant ILIKE ${like} OR p.title ILIKE ${like} OR s.color ILIKE ${like} OR s.size ILIKE ${like})`:Prisma.empty}
   ORDER BY (lower(s.code)=lower(${search})) DESC,s.code,s.id LIMIT 30`;
  // Hidden merchandise is deliberately searchable: unlisting a SKU does not remove physical units.
  return {items:rows.map(({size,color,...row})=>({...row,variant:frozenSkuVariant({size,color,variant:row.variant})}))};
 }

 async post(actor:Actor,input:MarketWriteoffDto){
  warehouseAdmin(actor,'stock');
  const data=normalize(input),{requestKey,warehouseId,reason,lines}=data;
  try{
   return await this.db.$transaction(async tx=>{
    const [person]=await tx.$queryRaw<{name:string|null}[]>`SELECT name FROM "User" WHERE id=${actor.sub} AND "isActive" AND role='ADMIN' FOR SHARE`;
    if(!person)throw new ForbiddenException();
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(18044,hashtext(${requestKey}))`;
    const prior=await tx.marketWriteoffDocument.findUnique({where:{requestKey},select:{...documentSelect,actorUserId:true}});
    if(prior){
     if(!sameDocument(prior,actor,data))throw new ConflictException('Этот номер уже использован для другого списания.');
     const {actorUserId:_actor,...receipt}=prior;
     return view(receipt);
    }
    const [warehouse]=await tx.$queryRaw<{name:string}[]>`SELECT name FROM "MarketWarehouse" WHERE id=${warehouseId} AND "isActive" FOR SHARE`;
    if(!warehouse)throw new NotFoundException({code:'MARKET_WRITEOFF_REFERENCE_UNAVAILABLE',requestKey,
     message:'Для списания выберите действующий склад.'});
    const skus=await tx.$queryRaw<Sku[]>`
     SELECT sku.id,sku.code,sku.variant,sku.color,sku.size,product.title
     FROM "MarketSku" sku JOIN "MarketProduct" product ON product.id=sku."productId"
     WHERE sku.id IN (${Prisma.join(lines.map(l=>l.skuId))}) ORDER BY sku.id FOR SHARE OF sku`;
    if(skus.length!==lines.length)throw new NotFoundException({code:'MARKET_WRITEOFF_REFERENCE_UNAVAILABLE',requestKey,
     message:'Одна или несколько позиций не найдены.'});
    try{await assertOrdinaryStockHasNoMarkedUnits(tx,lines.map(l=>l.skuId))}
    catch(e){if(e instanceof ConflictException)throw new NotFoundException({code:'MARKET_WRITEOFF_REFERENCE_UNAVAILABLE',requestKey,
     message:'Маркированный товар требует поштучного списания.'});throw e;}
    const byId=new Map(skus.map(row=>[row.id,row]));
    const {id:documentId}=await tx.marketWriteoffDocument.create({data:{requestKey,warehouseId,warehouseName:warehouse.name,
     actorUserId:actor.sub,actorLabel:person.name?.trim().slice(0,120)||'Администратор',reason},select:{id:true}});
    // Same lock order as reservations/dispatch/receiving. The guarded UPDATE rechecks
    // committed reservations under the row lock; a failed second line rolls all rows back.
    for(const {skuId,quantity,position} of [...lines].sort((a,b)=>a.skuId<b.skuId?-1:1)){
     const sku=byId.get(skuId)!;
     const [stock]=await tx.$queryRaw<Balance[]>`
      UPDATE "MarketInventory" SET "onHand"="onHand"-${quantity},
       "updatedAt"=GREATEST(clock_timestamp(),"updatedAt"+INTERVAL '1 millisecond')
      WHERE "warehouseId"=${warehouseId} AND "skuId"=${skuId} AND "onHand"-reserved>=${quantity}
      RETURNING id,"onHand",reserved`;
     if(!stock)throw new ConflictException({code:'MARKET_WRITEOFF_STOCK_UNAVAILABLE',requestKey,skuId,
      message:`Для ${sku.code} не хватает свободного остатка. Списание не проведено.`});
     // Quarantine is a separate ledger bucket, not counted in onHand. Never touch it or reserved.
     const movement=await tx.marketStockMovement.create({data:{inventoryId:stock.id,actorUserId:actor.sub,kind:'ADJUSTMENT',
      reason,onHandDelta:-quantity,onHandAfter:stock.onHand,reservedAfter:stock.reserved},select:{id:true}});
     await tx.marketWriteoffLine.create({data:{documentId,position,skuId,skuCode:sku.code,title:sku.title,
      variant:frozenSkuVariant(sku),quantity,movementId:movement.id}});
    }
    return view(await tx.marketWriteoffDocument.findUniqueOrThrow({where:{id:documentId},select:documentSelect}));
   },{timeout:20_000});
  }catch(error){
   if(error instanceof Prisma.PrismaClientKnownRequestError&&
    (['P2034','P2028'].includes(error.code)||error.code==='P2010'&&['40P01','40001'].includes(String(error.meta?.code))))
    throw new ServiceUnavailableException({code:'MARKET_WRITEOFF_UNCONFIRMED',requestKey,
     message:'Ответ на проведение не получен. Проверьте списание по номеру или повторите с теми же данными.'});
   throw error;
  }
 }
}
