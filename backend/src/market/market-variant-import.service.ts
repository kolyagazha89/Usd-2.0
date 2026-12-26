import {createHash} from 'node:crypto';
import {ConflictException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey} from './market-reservation.service';
import {warehouseAdmin,type WarehouseMode} from './market-stock-access';
import {marketVariantCsv,parseMarketVariantCsv,planVariantCsv,type VariantCsvRow} from './market-variant-csv';
import {changesSkuIdentity,lockedSkuIdentities,skuIdentityLockedMessage} from './market-sku-identity';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
const select={id:true,productId:true,code:true,variant:true,barcode:true,priceMinor:true,isActive:true,updatedAt:true} as const;
const rev=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function totals(plan:ReadonlyArray<{action:ReturnType<typeof planVariantCsv>[number]['action']}>){
 return {create:plan.filter(x=>x.action==='create').length,update:plan.filter(x=>x.action==='update').length,
  unchanged:plan.filter(x=>x.action==='same').length,conflicts:plan.filter(x=>x.action==='conflict').length};
}
@Injectable()
export class MarketVariantImportService{
 constructor(private readonly db:PrismaService){}
 private async check(db:Db,id:string,rows:VariantCsvRow[]){
  const product=await db.marketProduct.findUnique({where:{id},select:{id:true,title:true,updatedAt:true}});
  if(!product)throw new NotFoundException('Товар недоступен.');
  const codes=rows.map(row=>row.code),barcodes=rows.flatMap(row=>row.barcode?[row.barcode]:[]);
  const before=await db.marketSku.findMany({where:{OR:[{code:{in:codes}},{barcode:{in:barcodes}}]},
   select,orderBy:{id:'asc'}});
  const plan=planVariantCsv(id,rows,before);
  const relabelled=plan.flatMap(item=>item.action==='update'&&item.before&&changesSkuIdentity(item.before,item.row)?[item.before.id]:[]);
  const locked=await lockedSkuIdentities(db,relabelled);
  const checked=plan.map(item=>item.action==='update'&&item.before&&locked.has(item.before.id)
   ?{...item,action:'conflict' as const,reason:skuIdentityLockedMessage}:item);
  return {product,plan:checked,before,revision:rev([product,rows,before])};
 }
 async preview(actor:Actor,id:string,csv:string,mode:WarehouseMode='sandbox'){
  warehouseAdmin(actor,mode);id=marketKey(id);
  const {product,plan,revision}=await this.check(this.db,id,parseMarketVariantCsv(csv));
  return {title:product.title,items:plan,summary:totals(plan),revision,simulation:mode==='sandbox'};
 }
 async commit(actor:Actor,id:string,csv:string,expected:string,appendOnly=false,mode:WarehouseMode='sandbox'){
  warehouseAdmin(actor,mode);id=marketKey(id);const rows=parseMarketVariantCsv(csv);
  try{
   return await this.db.$transaction(async tx=>{
    if(!(await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketProduct" WHERE id=${id} FOR UPDATE`).length){
     throw new NotFoundException('Товар недоступен.');
    }
    // Match the single-editor product → SKU lock order and the stock writers'
    // sorted SKU order. A first receipt posted after preview must be visible.
    await tx.$queryRaw(Prisma.sql`SELECT id FROM "MarketSku" WHERE "productId"=${id}
     AND code IN (${Prisma.join(rows.map(row=>row.code))}) ORDER BY id ASC FOR UPDATE`);
    const latest=await this.check(tx,id,rows);
    if(latest.revision!==expected)throw new ConflictException('Товар или варианты изменились. Сначала обновите предпросмотр.');
    const summary=totals(latest.plan);
    if(summary.conflicts){
     const used=latest.plan.find(item=>item.action==='conflict'&&item.before);
     if(used)throw new ConflictException({code:'MARKET_SKU_IDENTITY_LOCKED',message:used.row.code+': '+skuIdentityLockedMessage});
     throw new ConflictException('Исправьте конфликты SKU и штрихкодов. Ничего не изменилось.');
    }
    if(appendOnly&&summary.update)throw new ConflictException('Один из артикулов уже занят. Существующие варианты не изменены.');
    for(const entry of latest.plan){
     if(entry.action==='same')continue;
     if(entry.action==='create'){
      await tx.marketSku.create({data:{...entry.row,productId:id,currency:'RUB'}});
      continue;
     }
     if(entry.action!=='update'||!entry.before)throw new ConflictException('Вариант изменился. Обновите предпросмотр.');
     const previous=latest.before.find(row=>row.id===entry.before!.id)!;
     const changed=await tx.marketSku.updateMany({where:{id:previous.id,productId:id,updatedAt:previous.updatedAt,code:previous.code,variant:previous.variant,
      priceMinor:previous.priceMinor,isActive:previous.isActive,barcode:previous.barcode},data:entry.row});
     if(!changed.count)throw new ConflictException('Вариант изменился. Импорт целиком отменён.');
    }
    await tx.auditLog.create({data:{userId:actor.sub,action:appendOnly?'MARKET_VARIANTS_ADDED':'MARKET_VARIANT_CSV_IMPORT',entity:'MarketProduct',entityId:id,
     metadata:{created:summary.create,updated:summary.update}}});
    return {summary,simulation:mode==='sandbox'};
   },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted});
  }catch(error){
   if((error as {code?:string})?.code==='P2002')throw new ConflictException('Артикул или штрихкод заняли после предпросмотра. Импорт отменён.');
   throw error;
  }
 }
 async export(actor:Actor,id:string,mode:WarehouseMode='sandbox'){
  warehouseAdmin(actor,mode);id=marketKey(id);
  if(!await this.db.marketProduct.findUnique({where:{id},select:{id:true}}))throw new NotFoundException('Товар недоступен.');
  const variants=await this.db.marketSku.findMany({where:{productId:id},select,orderBy:{code:'asc'},take:201});
  return {csv:marketVariantCsv(variants.slice(0,200)),rows:Math.min(variants.length,200),truncated:variants.length>200,simulation:mode==='sandbox'};
 }
}
