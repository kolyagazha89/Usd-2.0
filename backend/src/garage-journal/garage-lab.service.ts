import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {GarageJournalService} from './garage-journal.service';
import {labMeasurement,laboratorySource} from './garage-lab-policy';
import type {GarageLabRequestDto,GarageLabDecisionDto} from './garage-lab.dto';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
const select={id:true,stepVersion:true,side:true,reading:true,systemLabel:true,state:true,reviewNote:true,resolvedAt:true,
 evidenceUrl:true,contextNote:true,createdAt:true} as const;
function idKey(value:string){
 if(!/^[a-z0-9_-]{1,128}$/i.test(value))throw new NotFoundException('Замер недоступен');
 return value;
}
function noteText(value:string|undefined){
 const text=(value??'').trim();
 if(text.length>400||/[\x00-\x1f\x7f]/.test(text))throw new BadRequestException('Примечание должно быть коротким, без переносов строк.');
 return text;
}
@Injectable()
export class GarageLabService{
 constructor(private readonly db:PrismaService,private readonly journal:GarageJournalService){}
 private async enabled(){if(!await this.journal.enabled())throw new NotFoundException('Лаборатория USD недоступна');}
 private async admin(actor:Actor){await this.enabled();if(actor.role!=='ADMIN')throw new ForbiddenException();}
 private scope(actor:Actor,carId:string,stepId:string){
  return {id:idKey(stepId),carId:idKey(carId),ownerUserId:actor.sub,
   car:{isActive:true,participant:{mergeAsSource:null,user:{id:actor.sub,isActive:true}}}} satisfies Prisma.GarageProjectStepWhereInput;
 }
 async list(actor:Actor,carId:string,id:string){
  await this.enabled();
  const step=await this.db.garageProjectStep.findFirst({where:this.scope(actor,carId,id),select:{version:true,labConfirmations:{select}}});
  if(!step)throw new NotFoundException('Этап проекта недоступен');
  return {items:step.labConfirmations.filter(row=>row.stepVersion===step.version)};
 }
 async submit(actor:Actor,carId:string,id:string,input:GarageLabRequestDto){
  await this.enabled();id=idKey(id);
  if(input.acknowledged!==true)throw new BadRequestException('Подтвердите передачу данных замера организатору.');
  const evidenceUrl=laboratorySource(input.evidenceUrl),contextNote=noteText(input.note);
  return this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT id FROM "GarageProjectStep" WHERE id=${id} AND "ownerUserId"=${actor.sub} FOR UPDATE`;
   const step=await tx.garageProjectStep.findFirst({where:this.scope(actor,carId,id),select:{id:true,version:true,ownerParticipantId:true,
    beforeRead:true,afterRead:true,beforeVersionLabel:true,afterVersionLabel:true,car:{select:{participantId:true}}}});
   if(!step||step.ownerParticipantId!==step.car.participantId)throw new NotFoundException('Этап проекта недоступен');
   if(input.version!==step.version)throw new ConflictException('Этап изменился. Откройте свежую версию.');
   const before=input.side==='BEFORE';
   const measure=labMeasurement(before?step.beforeRead:step.afterRead,before?step.beforeVersionLabel:step.afterVersionLabel);
   const target={stepId:step.id,stepVersion:step.version,side:input.side};
   const existing=await tx.garageLabConfirmation.findUnique({where:{stepId_stepVersion_side:target},select});
   if(existing){
    if(existing.state==='PENDING'&&existing.evidenceUrl===evidenceUrl&&existing.contextNote===contextNote)return existing;
    throw new ConflictException('У этой версии замера уже есть заявка. Измените замер, если данные исправлены.');
   }
   return tx.garageLabConfirmation.create({data:{...target,...measure,evidenceUrl,contextNote},select});
  });
 }
 async queue(actor:Actor,page?:string){
  await this.admin(actor);
  if(page!==undefined&&!/^(0|[1-9]\d?)$/.test(page))throw new BadRequestException('Неверная страница заявок.');
  const at=Number(page??0),limit=12;
  const rows=await this.db.garageLabConfirmation.findMany({where:{state:'PENDING'},select:{...select,step:{select:{
   title:true,version:true,happenedOn:true,car:{select:{brand:true,model:true}},
  }}},orderBy:[{createdAt:'desc'},{id:'desc'}],take:limit+1,skip:at*limit});
  return {items:rows.slice(0,limit),hasMore:rows.length>limit&&at<99};
 }
 async decide(actor:Actor,id:string,input:GarageLabDecisionDto){
  await this.admin(actor);id=idKey(id);const reviewNote=noteText(input.note);
  if(!reviewNote)throw new BadRequestException('Напишите основание для решения.');
  return this.db.$transaction(async tx=>{
   const linked=await tx.garageLabConfirmation.findUnique({where:{id},select:{stepId:true}});
   if(!linked)throw new NotFoundException('Заявка не найдена');
   await tx.$queryRaw`SELECT id FROM "GarageProjectStep" WHERE id=${linked.stepId} FOR UPDATE`;
   const row=await tx.garageLabConfirmation.findUnique({where:{id},select:{state:true,stepVersion:true,
    step:{select:{version:true,ownerParticipantId:true,ownerUserId:true,car:{select:{isActive:true,participantId:true,
     participant:{select:{user:{select:{id:true,isActive:true}},mergeAsSource:{select:{sourceId:true}}}},
    }}}},
   }});
   if(!row||row.state!=='PENDING')throw new ConflictException('Заявка уже рассмотрена.');
   if(input.state==='CONFIRMED'&&(row.step.version!==row.stepVersion||!row.step.car.isActive||
     row.step.ownerParticipantId!==row.step.car.participantId||row.step.car.participant.mergeAsSource||
     !row.step.car.participant.user?.isActive||row.step.car.participant.user?.id!==row.step.ownerUserId)){
    throw new ConflictException('Замер или владелец изменились. Подтверждение этой версии недоступно.');
   }
   const changed=await tx.garageLabConfirmation.updateMany({where:{id,state:'PENDING'},
    data:{state:input.state,reviewNote,resolvedAt:new Date()}});
   if(changed.count!==1)throw new ConflictException('Заявка уже рассмотрена.');
   await tx.auditLog.create({data:{userId:actor.sub,action:'GARAGE_LAB_'+input.state,entity:'GarageLabConfirmation',entityId:id,
    metadata:{stepId:linked.stepId,stepVersion:row.stepVersion,nonSport:true}}});
   return tx.garageLabConfirmation.findUniqueOrThrow({where:{id},select});
  });
 }
}
