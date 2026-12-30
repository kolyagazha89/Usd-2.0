import {russianStageWhere} from '../common/sporting-scope';
import {ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey,marketPage} from './market-reservation.service';
import {requireMarketSandbox} from './market-sandbox.service';
import type {MarketIssueGrantDto} from './market-desk.dto';

type Actor=AuthenticatedRequest['user'];
const selection={id:true,method:true,expiresAt:true,revokedAt:true,warehouse:{select:{name:true}},user:{select:{name:true,email:true}}} as const;
const shiftMs=24*60*60*1000;
const stageId=()=>process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID||'';
function admin(actor:Actor){requireMarketSandbox();if(actor.role!=='ADMIN')throw new ForbiddenException();}

@Injectable()
export class MarketDeskService{
 constructor(private readonly db:PrismaService){}
 async eligibility(actor:Actor){
  requireMarketSandbox();
  if(actor.role==='ADMIN')return {enabled:true};
  const configured=stageId();
  const eventRef=configured&&await this.db.stage.findFirst({where:{id:configured,...russianStageWhere(),isDeleted:false,status:{in:['PUBLISHED','COMPLETED']}},select:{id:true}})?configured:'';
  const match=await this.db.marketIssueGrant.findFirst({where:{userId:actor.sub,expiresAt:{gt:new Date()},revokedAt:null,
   user:{isActive:true,emailVerifiedAt:{not:null}},warehouse:{isActive:true},
   OR:[{method:'PICKUP',eventRef:''},...(eventRef?[{method:'EVENT' as const,eventRef,
    }]:[])]},select:{id:true}});
  return {enabled:Boolean(match)};
 }
 async list(actor:Actor,page?:string){
  admin(actor);const at=marketPage(page),limit=12;
  const configured=stageId();
  const [items,event]=await Promise.all([
   this.db.marketIssueGrant.findMany({select:selection,orderBy:[{expiresAt:'desc'},{id:'desc'}],skip:at*limit,take:limit+1}),
   configured?this.db.stage.findFirst({where:{id:configured,...russianStageWhere(),isDeleted:false,status:{in:['PUBLISHED','COMPLETED']}},select:{id:true}}):null,
  ]);
  return {items:items.slice(0,limit),hasMore:items.length>limit&&at<99,eventAvailable:Boolean(event)};
 }
 async grant(actor:Actor,input:MarketIssueGrantDto){
  admin(actor);
  const eventRef=input.method==='EVENT'?stageId():'';
  if(input.method==='EVENT'&&!eventRef)throw new NotFoundException('Тестовый этап выдачи не настроен.');
  const warehouseId=marketKey(input.warehouseId),email=input.email.trim().toLowerCase();
  return this.db.$transaction(async tx=>{
   const [user,warehouse,stage]=await Promise.all([
    tx.user.findFirst({where:{email,isActive:true,role:'PARTICIPANT',emailVerifiedAt:{not:null}},select:{id:true}}),
    tx.marketWarehouse.findFirst({where:{id:warehouseId,isActive:true},select:{id:true}}),
    // eventRef is not a Stage FK. Serialize creation/renewal of a desk
    // grant with host-country changes until the grant write commits.
    eventRef?tx.$queryRaw<{id:string}[]>`SELECT g.id FROM "Stage" g JOIN "Season" s ON s.id=g."seasonId"
      WHERE g.id=${eventRef} AND NOT g."isDeleted" AND g.status IN ('PUBLISHED','COMPLETED')
      AND (s."seriesCode" IS NULL OR s."seriesCode"='RU') FOR SHARE OF g`.then(rows=>rows[0]??null):true,
   ]);
   if(!user||!warehouse||!stage)throw new NotFoundException('Проверьте подтверждённый аккаунт сотрудника, точку и тестовый этап.');
   const scope={userId:user.id,warehouseId,method:input.method,eventRef};
   const expiresAt=new Date(Date.now()+shiftMs);
   const item=await tx.marketIssueGrant.upsert({where:{userId_warehouseId_method_eventRef:scope},
    create:{...scope,expiresAt},update:{expiresAt,revokedAt:null},select:selection});
   await this.audit(tx,actor,item.id,'MARKET_DESK_GRANT');
   return item;
  });
 }
 async revoke(actor:Actor,id:string){
  admin(actor);
  return this.db.$transaction(async tx=>{
   const changed=await tx.marketIssueGrant.updateMany({where:{id:marketKey(id),revokedAt:null},data:{revokedAt:new Date()}});
   const item=await tx.marketIssueGrant.findUnique({where:{id},select:selection});
   if(!item)throw new NotFoundException('Доступ сотрудника не найден.');
   if(changed.count)await this.audit(tx,actor,item.id,'MARKET_DESK_REVOKE');
   return item;
  });
 }
 private audit(tx:Prisma.TransactionClient,actor:Actor,entityId:string,action:string){
  return tx.auditLog.create({data:{userId:actor.sub,action,entity:'MarketIssueGrant',entityId}});
 }
}
