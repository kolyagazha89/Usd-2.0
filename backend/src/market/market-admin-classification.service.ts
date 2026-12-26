import {BadRequestException,ForbiddenException,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {readLiveMerchantConfig} from './market-commercial-config';
import {currentMarkingDecision,markingFacts,markingSkuSelect} from './market-marking-policy';
import {MarketMarkingService,type MarkingApprovalInput} from './market-marking.service';
import {marketKey} from './market-reservation.service';
import {MarketSkuFiscalService,type FiscalApprovalInput} from './market-sku-fiscal.service';
import {warehouseAdmin} from './market-stock-access';

type Actor=AuthenticatedRequest['user'];
type Tx=Prisma.TransactionClient;
const txPolicy={isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:12_000};
const markingSelect={id:true,revision:true,decision:true,tnVed:true,okpd2:true,gtin:true,evidenceRef:true,createdAt:true} as const;
const fiscalSelect={id:true,revision:true,vatCode:true,markingApprovalId:true,evidenceRef:true,createdAt:true} as const;
const select={...markingSkuSelect,
 markingApprovals:{take:1,orderBy:{revision:'desc'},select:{...markingSelect,factsHash:true}},
 fiscalApprovals:{take:1,orderBy:{revision:'desc'},select:{...fiscalSelect,factsHash:true,policyVersion:true}},
} as const satisfies Prisma.MarketSkuSelect;
type ClassificationRow=Prisma.MarketSkuGetPayload<{select:typeof select}>;
function auth(actor:Actor){
 if(!actor||actor.role!=='ADMIN'||typeof actor.sub!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(actor.sub))throw new ForbiddenException();
 // Independent of public store opening/merchant activation; synthetic and venue cannot write.
 warehouseAdmin(actor,'stock');
}
async function account(tx:Tx,actor:Actor){
 const [active]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND role='ADMIN' AND "isActive" AND "emailVerifiedAt" IS NOT NULL FOR SHARE`;
 if(!active)throw new ForbiddenException();
}
const unknown=()=>new NotFoundException('Вариант товара не найден.');
const idempotence=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export function classificationView(row:ClassificationRow,policyVersion:string|null,hasMarkedHistory:boolean){
 const current=currentMarkingDecision(row),mark=row.markingApprovals[0],tax=row.fiscalApprovals[0];
 const markingState=current?.decision==='REQUIRED'?'REQUIRED':current?.decision==='NOT_REQUIRED'?'NOT_REQUIRED':mark?'STALE':'MISSING';
 const fiscalState=!policyVersion?'POLICY_UNAVAILABLE':!tax?'MISSING':
  !current||tax.policyVersion!==policyVersion||tax.markingApprovalId!==current.id||tax.factsHash!==markingFacts(row)||
  !Number.isInteger(tax.vatCode)||tax.vatCode<1||tax.vatCode>12?'STALE':'APPROVED';
 const latestMarking=mark?{id:mark.id,revision:mark.revision,decision:mark.decision,tnVed:mark.tnVed,okpd2:mark.okpd2,gtin:mark.gtin,
  evidenceRef:mark.evidenceRef,createdAt:mark.createdAt}:null;
 const latestFiscal=tax?{id:tax.id,revision:tax.revision,vatCode:tax.vatCode,markingApprovalId:tax.markingApprovalId,
  evidenceRef:tax.evidenceRef,createdAt:tax.createdAt}:null;
 return {skuId:row.id,policyAvailable:policyVersion!==null,marking:{state:markingState,latest:latestMarking},fiscal:{state:fiscalState,latest:latestFiscal},
  commercialState:markingState==='REQUIRED'||hasMarkedHistory?'MARKED_SALE_UNAVAILABLE':
   markingState==='NOT_REQUIRED'&&fiscalState==='APPROVED'?'DOCUMENTS_READY':'DOCUMENTS_MISSING'} as const;
}
type MarkingWrite=Omit<MarkingApprovalInput,'skuId'>&{expectedRevision:number};
type FiscalWrite=Omit<FiscalApprovalInput,'skuId'|'policyVersion'>&{expectedRevision:number;expectedMarkingApprovalId:string};

/** Private admin configuration only. No account probe, provider operation or release control. */
@Injectable()
export class MarketAdminClassificationService {
 private readonly marking:MarketMarkingService;
 private readonly fiscal:MarketSkuFiscalService;
 constructor(private readonly db:PrismaService){
  this.marking=new MarketMarkingService(db);
  this.fiscal=new MarketSkuFiscalService(db);
 }
 async status(actor:Actor,skuRef:string){
  auth(actor);const skuId=marketKey(skuRef),policy=readLiveMerchantConfig();
  return this.db.$transaction(async tx=>{
   await account(tx,actor);
   const row=await tx.marketSku.findUnique({where:{id:skuId},select});
   if(!row)throw unknown();
   const marked=await tx.marketSkuMarkingApproval.findFirst({where:{skuId,decision:'REQUIRED'},select:{id:true}});
   return classificationView(row,policy?.policyVersion??null,marked!==null);
  },txPolicy);
 }
 async history(actor:Actor,skuRef:string){
  auth(actor);const skuId=marketKey(skuRef);
  return this.db.$transaction(async tx=>{
   await account(tx,actor);
   if(!await tx.marketSku.findUnique({where:{id:skuId},select:{id:true}}))throw unknown();
   const marking=await tx.marketSkuMarkingApproval.findMany({where:{skuId},select:markingSelect,orderBy:{revision:'desc'},take:21});
   const fiscal=await tx.marketSkuFiscalApproval.findMany({where:{skuId},select:fiscalSelect,orderBy:{revision:'desc'},take:21});
   return {skuId,marking:marking.slice(0,20),fiscal:fiscal.slice(0,20),truncated:marking.length>20||fiscal.length>20};
  },txPolicy);
 }
 async submitted(actor:Actor,skuRef:string,requestKey:string,kind:'marking'|'fiscal'){
  auth(actor);const skuId=marketKey(skuRef);
  if(typeof requestKey!=='string'||!idempotence.test(requestKey))throw new BadRequestException('Некорректный номер операции.');
  return this.db.$transaction(async tx=>{
   await account(tx,actor);
   const where={skuId,requestKey:requestKey.toLowerCase(),actorUserId:actor.sub};
   const receipt=kind==='marking'?await tx.marketSkuMarkingApproval.findFirst({where,select:{id:true,skuId:true,revision:true,decision:true}}):
    await tx.marketSkuFiscalApproval.findFirst({where,select:{id:true,skuId:true,revision:true,vatCode:true}});
   if(!receipt)throw new NotFoundException('Документ не найден.');
   return receipt;
  },txPolicy);
 }
 async postMarking(actor:Actor,skuRef:string,input:MarkingWrite){
  auth(actor);const skuId=marketKey(skuRef);
  const {requestKey,expectedRevision,decision,tnVed,okpd2,gtin,evidenceRef}=input;
  return this.marking.approve(actor,{skuId,requestKey,decision,tnVed,okpd2,gtin,evidenceRef},{expectedRevision});
 }
 async postFiscal(actor:Actor,skuRef:string,input:FiscalWrite){
  auth(actor);const skuId=marketKey(skuRef);
  const config=readLiveMerchantConfig();
  if(!config){
   await this.db.$transaction(tx=>account(tx,actor),txPolicy);
   throw new ServiceUnavailableException('Фискальная политика магазина не настроена.');
  }
  const {requestKey,expectedRevision,expectedMarkingApprovalId,vatCode,evidenceRef}=input;
  return this.fiscal.approve(actor,{skuId,requestKey,vatCode,evidenceRef,policyVersion:config.policyVersion},config.policyVersion,{expectedRevision,expectedMarkingApprovalId});
 }
}
