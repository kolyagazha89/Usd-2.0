import {BadRequestException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {publicationVersion} from '../participants/publication-consent';
import {PrismaService} from '../prisma/prisma.service';
import {fullTeamManagement} from '../teams/team-management.service';
import {communityAthleteWhere} from './community-follow-policy';
import {GarageJournalService} from './garage-journal.service';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
const limit=12;
function target(kind:string,id:string){
 if((kind!=='athletes'&&kind!=='teams')||!/^[a-z0-9_-]{1,128}$/i.test(id))throw new NotFoundException('Подписка недоступна');
 return kind;
}
function pageNumber(page?:string){
 if(page!==undefined&&!/^(0|[1-9]\d?)$/.test(page))throw new BadRequestException('Некорректная страница подписок');
 return Number(page??0);
}

@Injectable()
export class CommunityFollowService{
 constructor(private readonly db:PrismaService,private readonly garage:GarageJournalService){}
 private async requireEnabled(){if(!await this.garage.enabled())throw new NotFoundException('Подписки недоступны');}
 private async requirePublic(db:Db,kind:'athletes'|'teams',id:string){
  if(kind==='athletes'){
   const settings=await db.siteSettings.findUnique({where:{id:'default'},select:{legal:true}});
   const consent=publicationVersion(settings?.legal);
   if(consent&&(await db.participant.findFirst({where:{id,...communityAthleteWhere(consent.slice(consent.indexOf('@')))},select:{id:true}})))return;
  }else if(await fullTeamManagement(db)&&await db.team.findFirst({where:{id,isActive:true},select:{id:true}}))return;
  throw new NotFoundException('Открытая подписка недоступна');
 }
 async action(actor:Actor,type:string,id:string,kind:'read'|'follow'|'unfollow'){
  await this.requireEnabled();const family=target(type,id),userId=actor.sub;
  return this.db.$transaction(async tx=>{
   if(kind!=='unfollow')await this.requirePublic(tx,family,id);
   if(family==='athletes'){
    const key={userId,participantId:id};
    if(kind==='read')return {following:!!await tx.communityAthleteFollow.findUnique({where:{userId_participantId:key},select:{userId:true}})};
    if(kind==='follow')await tx.communityAthleteFollow.createMany({data:[key],skipDuplicates:true});
    else await tx.communityAthleteFollow.deleteMany({where:key});
   }else{
    const key={userId,teamId:id};
    if(kind==='read')return {following:!!await tx.communityTeamFollow.findUnique({where:{userId_teamId:key},select:{userId:true}})};
    if(kind==='follow')await tx.communityTeamFollow.createMany({data:[key],skipDuplicates:true});
    else await tx.communityTeamFollow.deleteMany({where:key});
   }
   return {following:kind==='follow'};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async teamNews(actor:Actor,page?:string){
  await this.requireEnabled();const current=pageNumber(page);
  return this.db.$transaction(async tx=>{
   if(!await fullTeamManagement(tx))return {enabled:false,items:[],hasMore:false};
   const rows=await tx.teamPost.findMany({where:{status:'PUBLISHED',publishedAt:{lte:new Date()},
    team:{isActive:true,communityFollowers:{some:{userId:actor.sub}}}},select:{
     id:true,title:true,body:true,kind:true,publishedAt:true,team:{select:{id:true,name:true}},
    },orderBy:[{publishedAt:'desc'},{id:'desc'}],take:limit+1,skip:current*limit});
   return {enabled:true,items:rows.slice(0,limit).map(({body,...row})=>({...row,excerpt:body.slice(0,240)})),hasMore:rows.length>limit&&current<99};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
}
