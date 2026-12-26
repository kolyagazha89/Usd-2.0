import {getMarketStorefront,lockMarketStorefront,requireMarketStorefrontOpen} from './market-storefront-policy';
import {ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import type {MarketPreorderDto,MarketPreorderOfferDto} from './market-preorder.dto';
import {canListPreorder,preorderQuantity,preorderToday,validatePreorderOffer} from './market-preorder-policy';
import {marketKey,marketPage,marketPilotEnabled,requireMarketPilot} from './market-reservation.service';
import {marketCurrency} from './market-stock-policy';
import {requireMarketSandbox} from './market-sandbox.service';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
const offerSelect={id:true,skuId:true,claimed:true,limit:true,closesOn:true,plannedOn:true,isActive:true,
 sku:{select:{isActive:true,variant:true,code:true,currency:true,product:{select:{title:true,isActive:true}}}}} as const;
const receipt={id:true,quantity:true,plannedOn:true,state:true,createdAt:true,offerId:true,
 offer:{select:{closesOn:true,isActive:true,sku:{select:{productId:true,variant:true,product:{select:{title:true}}}}}}} as const;
function admin(actor:Actor){requireMarketSandbox();if(actor.role!=='ADMIN')throw new ForbiddenException();}
async function holdOffer(tx:Db,id:string){
 const row=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketPreorderOffer" WHERE id=${id} FOR UPDATE`;
 if(!row.length)throw new NotFoundException('Тестовый предзаказ не найден.');
}
@Injectable()
export class MarketPreorderService{
 constructor(private readonly db:PrismaService){}
 async publicOffers(productId:string,after?:string){
  requireMarketSandbox();
  if(!await marketPilotEnabled(this.db)||(await getMarketStorefront(this.db)).storefrontPaused)return {simulation:true,items:[]};
  // Exhausted quotas must not occupy a page. An exclusive key is stable
  // even when an offer disappears after the previous page was read.
  const cursor=after===undefined?undefined:marketKey(after),today=new Date(),limit=40;
  const rows=await this.db.marketPreorderOffer.findMany({where:{
   sku:{productId:marketKey(productId),isActive:true,currency:marketCurrency,product:{isActive:true}},
   ...(cursor?{skuId:{gt:cursor}}:{}),claimed:{lt:this.db.marketPreorderOffer.fields.limit},
   closesOn:{gte:preorderToday(today)},isActive:true,
  },select:offerSelect,orderBy:{skuId:'asc'},take:limit+1});
  const page=rows.slice(0,limit);
  return {simulation:true,items:page.filter(row=>canListPreorder(row,true,today)).map(row=>({
   id:row.id,skuId:row.skuId,variant:row.sku.variant,available:row.limit-row.claimed,closesOn:row.closesOn,plannedOn:row.plannedOn,
  })),...(rows.length>limit?{nextAfter:page[page.length-1].skuId}:{})};
 }
 async mine(actor:Actor,page?:string){
  requireMarketSandbox();const at=marketPage(page),limit=12;
  const items=await this.db.marketPreorderRequest.findMany({where:{userId:actor.sub},select:receipt,
   orderBy:[{createdAt:'desc'},{id:'desc'}],skip:at*limit,take:limit+1});
  return {simulation:true,items:items.slice(0,limit),hasMore:items.length>limit&&at<99};
 }
 async queue(actor:Actor,page?:string){
  admin(actor);const at=marketPage(page),limit=12;
  const items=await this.db.marketPreorderOffer.findMany({select:offerSelect,
   orderBy:[{isActive:'desc'},{closesOn:'desc'},{id:'desc'}],skip:at*limit,take:limit+1});
  return {simulation:true,items:items.slice(0,limit),hasMore:items.length>limit&&at<99};
 }
 async terms(actor:Actor,input:MarketPreorderOfferDto){
  admin(actor);
  const skuId=marketKey(input.skuId),terms=validatePreorderOffer(input);
  return this.db.$transaction(async tx=>{
   if(!(await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketSku" WHERE id=${skuId} FOR UPDATE`).length){
    throw new NotFoundException('Вариант товара недоступен.');
   }
   const old=await tx.marketPreorderOffer.findUnique({where:{skuId},select:offerSelect});
   if(!old)return tx.marketPreorderOffer.create({data:{...terms,skuId},select:offerSelect});
   await holdOffer(tx,old.id);
   const live=await tx.marketPreorderOffer.findUniqueOrThrow({where:{id:old.id},select:offerSelect});
   if(terms.limit<live.claimed||live.claimed>0&&(terms.closesOn!==live.closesOn||terms.plannedOn!==live.plannedOn)){
    throw new ConflictException('На предзаказ уже есть заявки. Даты и занятые места нельзя менять.');
   }
   return tx.marketPreorderOffer.update({where:{id:old.id},data:terms,select:offerSelect});
  });
 }
 async stop(actor:Actor,id:string){
  admin(actor);
  const row=await this.db.marketPreorderOffer.updateMany({where:{id:marketKey(id)},data:{isActive:false}});
  if(!row.count)throw new NotFoundException('Тестовый предзаказ не найден.');
  return {id,isActive:false};
 }
 async request(actor:Actor,input:MarketPreorderDto){
  requireMarketSandbox();const offerId=marketKey(input.offerId);
  try{
   return await this.db.$transaction(async tx=>{
    const storefront=await lockMarketStorefront(tx);
    await requireMarketPilot(tx);
    await holdOffer(tx,offerId);
    const old=await tx.marketPreorderRequest.findUnique({where:{userId_requestKey:{userId:actor.sub,requestKey:input.requestKey}},select:receipt});
    if(old){
     if(old.offerId===offerId&&old.quantity===input.quantity)return old;
     throw new ConflictException('Ключ уже использован для другой заявки предзаказа.');
    }
    requireMarketStorefrontOpen(storefront);
    const row=await tx.marketPreorderOffer.findUniqueOrThrow({where:{id:offerId},select:offerSelect});
    if(!canListPreorder(row,row.sku.isActive&&row.sku.product.isActive&&row.sku.currency===marketCurrency)||!preorderQuantity(input.quantity,row.claimed,row.limit)){
     throw new ConflictException('В тестовом предзаказе больше нет мест или сбор уже закрыт.');
    }
    const updated=await tx.marketPreorderOffer.updateMany({where:{id:offerId,isActive:true,closesOn:{gte:preorderToday(new Date())},
     claimed:{lte:row.limit-input.quantity},sku:{isActive:true,currency:marketCurrency,product:{isActive:true}}},data:{claimed:{increment:input.quantity}}});
    if(!updated.count)throw new ConflictException('Предзаказ изменился, обновите карточку товара.');
    return tx.marketPreorderRequest.create({data:{offerId,userId:actor.sub,plannedOn:row.plannedOn,quantity:input.quantity,requestKey:input.requestKey},select:receipt});
   });
  }catch(error){
   if((error as {code?:string})?.code==='P2002')throw new ConflictException('Для этого товара уже есть активный предзаказ или повтор запроса.');
   throw error;
  }
 }
 async cancel(actor:Actor,id:string){
  requireMarketSandbox();id=marketKey(id);
  return this.db.$transaction(async tx=>{
   const linked=await tx.marketPreorderRequest.findFirst({where:{id,userId:actor.sub},select:{offerId:true}});
   if(!linked)throw new NotFoundException('Тестовый предзаказ не найден.');
   await holdOffer(tx,linked.offerId);
   const row=await tx.marketPreorderRequest.findFirst({where:{id,userId:actor.sub},select:receipt});
   if(!row)throw new NotFoundException('Тестовый предзаказ не найден.');
   if(row.state==='CANCELLED')return row;
   const update=await tx.marketPreorderOffer.updateMany({where:{id:row.offerId,claimed:{gte:row.quantity}},data:{claimed:{decrement:row.quantity}}});
   if(!update.count)throw new ConflictException('Лимит не совпадает. Предзаказ не изменился.');
   return tx.marketPreorderRequest.update({where:{id},data:{state:'CANCELLED',cancelledAt:new Date()},select:receipt});
  });
 }
}
