import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {findPublicEquipment,normalizeEquipmentCatalog} from './public-equipment-model';
import {publicEquipmentEnabled} from './public-equipment.service';
import {normalizeEquipmentReview,publicEquipmentReview} from './equipment-review-policy';
import type {ReviewDecisionDto,ReviewInputDto} from './equipment-review.dto';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
const owner={id:true,rating:true,body:true,state:true,decisionReason:true,revision:true,publishedAt:true} as const;
const publicPart={id:true,rating:true,body:true,publishedAt:true} as const;
const pageSize=12;
function pageOf(page?:string){
 if(page!==undefined&&!/^(0|[1-9]\d?)$/.test(page))throw new BadRequestException('Некорректная страница отзывов');
 return Number(page??0);
}
async function requireAccess(db:PrismaService){
 if(!await publicEquipmentEnabled(db))throw new NotFoundException('Отзывы об оборудовании пока недоступны');
}
async function admin(actor:Actor,db:PrismaService){
 await requireAccess(db);
 if(actor.role!=='ADMIN')throw new ForbiddenException();
}

@Injectable()
export class EquipmentReviewService{
 constructor(private readonly db:PrismaService){}
 private async requireModel(tx:Db,id:string){
  const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{catalogs:true}});
  const model=findPublicEquipment(settings?.catalogs,id);
  if(!model)throw new NotFoundException('Модель не найдена');
  return model.id;
 }
 async publicList(id:string,page?:string){
  await requireAccess(this.db);const at=pageOf(page);
  return this.db.$transaction(async tx=>{
   const catalogId=await this.requireModel(tx,id);
   const where={catalogId,state:'PUBLISHED' as const};
   const rows=await tx.equipmentReview.findMany({where,select:publicPart,take:pageSize+1,skip:at*pageSize,
    orderBy:[{publishedAt:'desc'},{id:'desc'}]});
   const sample=await tx.equipmentReview.aggregate({where,_avg:{rating:true},_count:{_all:true}});
   return {items:rows.slice(0,pageSize).map(publicEquipmentReview),hasMore:rows.length>pageSize&&at<99,
    average:sample._avg.rating,count:sample._count._all};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async own(actor:Actor,id:string){
  await requireAccess(this.db);const catalogId=await this.requireModel(this.db,id);
  return {review:await this.db.equipmentReview.findUnique({where:{catalogId_userId:{catalogId,userId:actor.sub}},select:owner})};
 }
 async save(actor:Actor,id:string,input:ReviewInputDto){
  await requireAccess(this.db);const catalogId=await this.requireModel(this.db,id);
  const review=normalizeEquipmentReview(input);
  const data={...review,state:'PENDING' as const,publishedAt:null,decisionReason:null};
  return this.db.equipmentReview.upsert({where:{catalogId_userId:{catalogId,userId:actor.sub}},
   create:{...data,catalogId,userId:actor.sub},update:{...data,revision:{increment:1}},select:owner});
 }
 async remove(actor:Actor,id:string){
  await requireAccess(this.db);
  await this.db.equipmentReview.deleteMany({where:{catalogId:id,userId:actor.sub}});
  return {success:true};
 }
 async manage(actor:Actor,state?:string,page?:string){
  await admin(actor,this.db);const at=pageOf(page);
  if(state!==undefined&&state!=='PENDING'&&state!=='PUBLISHED'&&state!=='HIDDEN')throw new BadRequestException('Неизвестный статус отзыва');
  const current=(state??'PENDING') as 'PENDING'|'PUBLISHED'|'HIDDEN';
  const [rows,settings]=await Promise.all([
   this.db.equipmentReview.findMany({where:{state:current},select:{...owner,catalogId:true},orderBy:[{updatedAt:'desc'},{id:'desc'}],
    take:pageSize+1,skip:at*pageSize}),
   this.db.siteSettings.findUnique({where:{id:'default'},select:{catalogs:true}}),
  ]);
  const models=new Map(normalizeEquipmentCatalog(settings?.catalogs).map(row=>[row.id,row.brand+' '+row.model]));
  return {items:rows.slice(0,pageSize).map(row=>({...row,modelName:models.get(row.catalogId)??null})),hasMore:rows.length>pageSize&&at<99};
 }
 async decide(actor:Actor,id:string,input:ReviewDecisionDto){
  await admin(actor,this.db);
  return this.db.$transaction(async tx=>{
   const row=await tx.equipmentReview.findUnique({where:{id},select:{id:true,catalogId:true,state:true,revision:true}});
   if(!row)throw new NotFoundException('Отзыв не найден');
   const reason=input.reason?.trim()??'';
   const publish=input.action==='PUBLISH';
   if(!publish&&!reason)throw new BadRequestException('Укажите причину снятия отзыва.');
   if(publish&&(await this.requireModel(tx,row.catalogId))!==row.catalogId)throw new ConflictException('Модель объединена. Отзыв остался в архиве.');
   if(row.revision!==input.revision||publish&&row.state!=='PENDING'||!publish&&row.state==='HIDDEN'){
    throw new ConflictException('Отзыв изменился. Обновите список перед решением.');
   }
   const state=publish?'PUBLISHED':'HIDDEN';
   const changed=await tx.equipmentReview.updateMany({where:{id,revision:input.revision,state:row.state},
    data:{state,publishedAt:publish?new Date():null,decisionReason:publish?null:reason,revision:{increment:1}}});
   if(changed.count!==1)throw new ConflictException('Отзыв изменился. Обновите список перед решением.');
   await tx.auditLog.create({data:{userId:actor.sub,action:publish?'EQUIPMENT_REVIEW_PUBLISHED':'EQUIPMENT_REVIEW_HIDDEN',
    entity:'EquipmentReview',entityId:id,metadata:{catalogId:row.catalogId,revision:input.revision,state}}});
   return {id,state};
  });
 }
}
