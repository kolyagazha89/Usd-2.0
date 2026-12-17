import {createHash} from 'node:crypto';
import {siteFeatureEnabled} from '../site-settings/feature-controls';
import {BadRequestException,ConflictException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import type {SaveAudioCalculationDto,UpdateAudioCalculationDto} from './audio-tools.dto';
import {calculateAudioTool} from './calculation-engine';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;

export function audioToolsEnabled(db:Pick<PrismaService,'siteSettings'>){
 return siteFeatureEnabled(db,'audioTools');
}
const pageSize=20;
const select={id:true,kind:true,title:true,formulaVersion:true,input:true,output:true,assumption:true,createdAt:true} as const;
type SavedCalculation=Prisma.GarageCalculationGetPayload<{select:typeof select}>;
function stableJson(value:unknown):string{
 if(Array.isArray(value))return '['+value.map(stableJson).join(',')+']';
 if(value&&typeof value==='object'){
  const item=value as Record<string,unknown>;
  return '{'+Object.keys(item).sort().map(key=>JSON.stringify(key)+':'+stableJson(item[key])).join(',')+'}';
 }
 return JSON.stringify(value);
}
function revisionFor(row:SavedCalculation){
 return createHash('sha256').update(stableJson([row.id,row.kind,row.title,row.formulaVersion,row.input,row.output,row.assumption])).digest('hex');
}
function detail<T extends SavedCalculation>(row:T){
 let editable=false;
 try{
  const result=calculateAudioTool(row.kind,row.input);
  editable=result.formulaVersion===row.formulaVersion&&stableJson(result.inputs)===stableJson(row.input);
 }catch(e){if(!(e instanceof BadRequestException))throw e;}
 return {...row,revision:revisionFor(row),editable};
}

function key(value:string){
 if(!/^[a-z0-9_-]{1,128}$/i.test(value))throw new NotFoundException('Запись недоступна');
 return value;
}
function titleFor(value:string){
 const title=value.trim();
 if(!title||title.length>120||/[\u0000-\u001f\u007f]/u.test(title))throw new BadRequestException('Укажите название расчёта до 120 символов');
 return title;
}
async function requireEnabled(db:Pick<PrismaService,'siteSettings'>){
 if(!await audioToolsEnabled(db))throw new NotFoundException('Калькуляторы пока недоступны');
}

@Injectable()
export class AudioToolsService{
 constructor(private readonly db:PrismaService){}

 async calculate(kind:string,inputs:unknown){
  await requireEnabled(this.db);
  return calculateAudioTool(kind,inputs);
 }

 private async owner(db:Db,actor:Actor,id:string){
  const carId=key(id);
  const car=await db.car.findFirst({where:{id:carId,isActive:true,
   participant:{mergeAsSource:null,user:{id:actor.sub,isActive:true}}},select:{id:true,participantId:true}});
  if(!car)throw new NotFoundException('Автомобиль не найден');
  return {carId,ownerUserId:actor.sub,ownerParticipantId:car.participantId};
 }

 async list(actor:Actor,carId:string,page?:string){
  if(!await audioToolsEnabled(this.db))return {enabled:false,items:[],hasMore:false};
  if(page!==undefined&&!/^(?:0|[1-9]\d?)$/.test(page))throw new BadRequestException('Страница расчётов недоступна');
  const position=Number(page??0);
  return this.db.$transaction(async tx=>{
   const where=await this.owner(tx,actor,carId);
   const rows=await tx.garageCalculation.findMany({where,select,orderBy:[{createdAt:'desc'},{id:'desc'}],
    skip:position*pageSize,take:pageSize+1});
   return {enabled:true,items:rows.slice(0,pageSize),hasMore:rows.length>pageSize&&position<99};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }

 async save(actor:Actor,carId:string,payload:SaveAudioCalculationDto){
  await requireEnabled(this.db);
  const result=calculateAudioTool(payload.kind,payload.inputs);
  const title=titleFor(payload.title);
  return this.db.$transaction(async tx=>{
   const where={...await this.owner(tx,actor,carId),requestKey:payload.requestKey};
   await tx.garageCalculation.createMany({data:[{...where,title,kind:result.kind,formulaVersion:result.formulaVersion,
    input:result.inputs as Prisma.InputJsonObject,output:result.values,assumption:result.assumption}],skipDuplicates:true});
   return tx.garageCalculation.findFirstOrThrow({where,select});
  });
 }

 async get(actor:Actor,carId:string,id:string){
  await requireEnabled(this.db);
  return this.db.$transaction(async tx=>{
   const where={...await this.owner(tx,actor,carId),id:key(id)};
   // Only the private owner detail needs to distinguish cars of the same model.
   // Keep the list, public calculator and write receipts free of vehicle metadata.
   const row=await tx.garageCalculation.findFirst({where,select:{...select,
    car:{select:{id:true,brand:true,model:true,registrationNumber:true}},
   }});
   if(!row)throw new NotFoundException('Расчёт не найден или недоступен для этой машины');
   return detail(row);
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }

 async update(actor:Actor,carId:string,id:string,payload:UpdateAudioCalculationDto){
  await requireEnabled(this.db);
  return this.db.$transaction(async tx=>{
   const where={...await this.owner(tx,actor,carId),id:key(id)};
   const row=await tx.garageCalculation.findFirst({where,select});
   if(!row)throw new NotFoundException('Расчёт не найден или недоступен для этой машины');
   const current=detail(row);
   if(payload.kind!==row.kind||!current.editable)throw new ConflictException('Этот расчёт нельзя изменить. Создайте новый, чтобы сохранить прежний результат.');
   const result=calculateAudioTool(row.kind,payload.inputs);
   const data={title:titleFor(payload.title),formulaVersion:result.formulaVersion,
    input:result.inputs as Prisma.JsonObject,output:result.values,assumption:result.assumption};
   const next=detail({...row,...data});
   // The same completed write can be retried after a lost response. An unrelated
   // concurrent change must never be replaced with this client's stale draft.
   if(next.revision===current.revision)return current;
   const conflict=()=>new ConflictException('Расчёт уже изменился в другом окне. Откройте сохранённую версию заново, чтобы не потерять изменения.');
   if(payload.revision!==current.revision)throw conflict();
   const updated=await tx.garageCalculation.updateMany({where:{...where,title:row.title,kind:row.kind,
    formulaVersion:row.formulaVersion,assumption:row.assumption,input:{equals:row.input??Prisma.JsonNull},output:{equals:row.output??Prisma.JsonNull}},data});
   if(updated.count!==1)throw conflict();
   return next;
  });
 }

 async remove(actor:Actor,carId:string,id:string){
  await requireEnabled(this.db);
  return this.db.$transaction(async tx=>{
   const where={...await this.owner(tx,actor,carId),id:key(id)};
   await tx.garageCalculation.deleteMany({where});
   return {removed:true};
  });
 }
}
