import {BadRequestException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import type {SaveAudioCalculationDto} from './audio-tools.dto';
import {calculateAudioTool} from './calculation-engine';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;

export function audioToolsEnabled(){
 return process.env.USD_AUDIO_TOOLS_ENABLED==='true'&&process.env.USD_VENUE_LAN_MODE!=='true';
}
const pageSize=20;
const select={id:true,kind:true,title:true,formulaVersion:true,input:true,output:true,assumption:true,createdAt:true} as const;
function key(value:string){
 if(!/^[a-z0-9_-]{1,128}$/i.test(value))throw new NotFoundException('Запись недоступна');
 return value;
}
function titleFor(value:string){
 const title=value.trim();
 if(!title||title.length>120||/[\u0000-\u001f\u007f]/u.test(title))throw new BadRequestException('Укажите название расчёта до 120 символов');
 return title;
}
function requireEnabled(){
 if(!audioToolsEnabled())throw new NotFoundException('Калькуляторы пока недоступны');
}

@Injectable()
export class AudioToolsService{
 constructor(private readonly db:PrismaService){}

 calculate(kind:string,inputs:unknown){
  requireEnabled();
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
  if(!audioToolsEnabled())return {enabled:false,items:[],hasMore:false};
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
  requireEnabled();
  const result=calculateAudioTool(payload.kind,payload.inputs);
  const title=titleFor(payload.title);
  return this.db.$transaction(async tx=>{
   const where={...await this.owner(tx,actor,carId),requestKey:payload.requestKey};
   await tx.garageCalculation.createMany({data:[{...where,title,kind:result.kind,formulaVersion:result.formulaVersion,
    input:result.inputs as Prisma.InputJsonObject,output:result.values,assumption:result.assumption}],skipDuplicates:true});
   return tx.garageCalculation.findFirstOrThrow({where,select});
  });
 }

 async remove(actor:Actor,carId:string,id:string){
  requireEnabled();
  return this.db.$transaction(async tx=>{
   const where={...await this.owner(tx,actor,carId),id:key(id)};
   await tx.garageCalculation.deleteMany({where});
   return {removed:true};
  });
 }
}
