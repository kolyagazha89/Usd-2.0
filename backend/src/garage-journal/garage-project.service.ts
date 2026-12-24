import {BadRequestException,ConflictException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import type {CreateGarageProjectStepDto,UpdateGarageProjectStepDto} from './garage-project.dto';
import {GarageJournalService} from './garage-journal.service';
import {normalizeProjectStep,projectDelta,readProjectReading} from './project-measurement';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;

const select={
 id:true,title:true,happenedOn:true,note:true,version:true,
 beforeVersionId:true,afterVersionId:true,beforeVersionLabel:true,afterVersionLabel:true,beforeRead:true,afterRead:true,
} as const;
type Step=Prisma.GarageProjectStepGetPayload<{select:typeof select}>;
const pageSize=20;
const versionPageSize=75;
const versionSelect={id:true,version:true,configuration:{select:{name:true}}} as const;
const savedVersions=(carId:string):Prisma.CarConfigurationVersionWhereInput=>({
 configuration:{carId},OR:[{additionalDescription:null},{additionalDescription:{not:'USD_ON_SITE_DRAFT_PENDING'}}],
});
const labelFor=(row:{version:number;configuration:{name:string}})=>row.configuration.name+' · версия '+row.version;
function pageOffset(page?:string){
 if(page!==undefined&&!/^(?:0|[1-9]\d?)$/.test(page))throw new BadRequestException('Страница проекта недоступна');
 return Number(page??0);
}

function out({beforeRead,afterRead,...step}:Step){
 const before=readProjectReading(beforeRead),after=readProjectReading(afterRead);
 return {...step,before,after,delta:projectDelta(before,after)};
}

@Injectable()
export class GarageProjectService {
 constructor(private readonly db:PrismaService,private readonly journal:GarageJournalService){}

 private key(id:string){
  if(!/^[a-z0-9_-]{1,128}$/i.test(id))throw new NotFoundException('Этап проекта недоступен');
  return id;
 }
 private async owner(db:Db,actor:Actor,carId:string){
  if(!await this.journal.enabled())throw new NotFoundException('Проект недоступен');
  const car=await db.car.findFirst({where:{id:this.key(carId),isActive:true,
   participant:{mergeAsSource:null,user:{id:actor.sub,isActive:true}}},select:{participantId:true}});
  if(!car)throw new NotFoundException('Автомобиль не найден');
  return {carId,ownerParticipantId:car.participantId,ownerUserId:actor.sub};
 }

 async list(actor:Actor,carId:string,page?:string){
  if(!await this.journal.enabled())return {enabled:false,items:[],hasMore:false};
  const position=pageOffset(page);
  return this.db.$transaction(async tx=>{
   const where=await this.owner(tx,actor,carId);
   const items=await tx.garageProjectStep.findMany({where,select,orderBy:[{happenedOn:'desc'},{id:'desc'}],skip:position*pageSize,take:pageSize+1});
   return {enabled:true,items:items.slice(0,pageSize).map(out),hasMore:items.length>pageSize&&position<99};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }

 async versions(actor:Actor,carId:string,page?:string){
  if(!await this.journal.enabled())return {enabled:false,items:[],hasMore:false};
  const position=pageOffset(page);
  return this.db.$transaction(async tx=>{
   await this.owner(tx,actor,carId);
   const rows=await tx.carConfigurationVersion.findMany({where:savedVersions(carId),select:versionSelect,
    orderBy:[{configuration:{name:'asc'}},{configurationId:'asc'},{version:'desc'},{id:'desc'}],
    skip:position*versionPageSize,take:versionPageSize+1,
   });
   return {enabled:true,items:rows.slice(0,versionPageSize).map(row=>({id:row.id,label:labelFor(row)})),
    hasMore:rows.length>versionPageSize&&position<99};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }

 private async snapshot(db:Db,carId:string,input:unknown,previous?:Step){
  const {before,after,...data}=normalizeProjectStep(input);
  const oldLabels=new Map<string,string>();
  if(previous?.beforeVersionId&&previous.beforeVersionLabel)oldLabels.set(previous.beforeVersionId,previous.beforeVersionLabel);
  if(previous?.afterVersionId&&previous.afterVersionLabel)oldLabels.set(previous.afterVersionId,previous.afterVersionLabel);
  const ids=[...new Set([data.beforeVersionId,data.afterVersionId].filter((id):id is string=>Boolean(id)))];
  const fresh=ids.filter(id=>!oldLabels.has(id));
  const rows=fresh.length?await db.carConfigurationVersion.findMany({
   where:{...savedVersions(carId),id:{in:fresh}},select:versionSelect,
  }):[];
  if(rows.length!==fresh.length)throw new BadRequestException('Одной из версий нет у этого автомобиля');
  const labels=new Map([...oldLabels,...rows.map(row=>[row.id,labelFor(row)] as const)]);
  return {...data,beforeVersionLabel:data.beforeVersionId?labels.get(data.beforeVersionId)??null:null,
   afterVersionLabel:data.afterVersionId?labels.get(data.afterVersionId)??null:null,
   beforeRead:before??Prisma.DbNull,afterRead:after??Prisma.DbNull};
 }

 async create(actor:Actor,carId:string,input:CreateGarageProjectStepDto){
  return this.db.$transaction(async tx=>{
   const scope=await this.owner(tx,actor,carId),where={...scope,requestKey:input.requestKey};
   const existing=await tx.garageProjectStep.findFirst({where,select});
   if(existing)return out(existing);
   const data=await this.snapshot(tx,carId,input);
   await tx.garageProjectStep.createMany({data:[{...where,...data}],skipDuplicates:true});
   const saved=await tx.garageProjectStep.findFirst({where,select});
   if(!saved)throw new ConflictException('Не удалось подтвердить запись. Повторите сохранение.');
   return out(saved);
  });
 }

 async update(actor:Actor,carId:string,id:string,input:UpdateGarageProjectStepDto){
  return this.db.$transaction(async tx=>{
   const where={...await this.owner(tx,actor,carId),id:this.key(id)};
   const current=await tx.garageProjectStep.findFirst({where,select});
   if(!current)throw new NotFoundException('Этап проекта недоступен');
   if(current.version!==input.version)throw new ConflictException('Этап уже изменён. Обновите список перед сохранением.');
   const data=await this.snapshot(tx,carId,input,current);
   const saved=await tx.garageProjectStep.updateMany({where:{...where,version:input.version},data:{...data,version:{increment:1}}});
   if(!saved.count)throw new ConflictException('Этап уже изменён. Обновите список перед сохранением.');
   const step=await tx.garageProjectStep.findFirstOrThrow({where,select});
   return out(step);
  });
 }
}
