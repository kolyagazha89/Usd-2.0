import {randomUUID} from 'node:crypto';
import {BadRequestException,ConflictException,ForbiddenException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import type {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {warehouseAdmin} from './market-stock-access';
import {marketKey} from './market-reservation.service';
import {documentInput} from './market-receipt-document';
import type {MarketReceiptDocumentDto} from './market-receiving.dto';
import {MarketReceivingService,type MarkedReceiptWriter} from './market-receiving.service';
import {currentMarkingDecision,decryptMarkCode,encryptMarkCode,markingHash,markingSkuSelect,parseLightIndustryMark} from './market-marking-policy';

type Actor=AuthenticatedRequest['user'];type Tx=Prisma.TransactionClient;
type Parsed=ReturnType<typeof parseLightIndustryMark>;
export type MarkingReceiptEvidence={externalDocumentId:string;scopeHash:string;ownershipTransferAccepted:boolean;observedAt:Date};
export interface MarketMarkingReceiptPort{
 readonly source:'CHZ'|'EDO';readonly environment:'FIXTURE'|'PRODUCTION';
 // Read-only authoritative proof of an ALREADY accepted incoming ownership transfer.
 // Adapter must resolve actual supplier/receiver identities and every exact mark from the external document.
 // Returning the request verbatim or checking structural validity is NOT evidence.
 read(input:{externalDocumentId:string;scopeHash:string;supplierId:string;warehouseId:string;batchCode:string;
  receivedOn:string;lines:{skuId:string;quantity:number;unitCostMinor:number;markCodes:string[]}[]}):Promise<MarkingReceiptEvidence>;
}
export type MarkedReceiptInput={receipt:MarketReceiptDocumentDto;externalDocumentId:string;markedLines:{skuId:string;codes:unknown[]}[]};
const conflict=(message:string)=>new ConflictException(message),notReady=()=>new ServiceUnavailableException('Получение доказательства принятой накладной не подключено.');
const exactRef=/^[A-Za-z0-9._:-]{1,128}$/;
const maxCodes=500,ageMs=60_000;
export const markedUnitAad=(row:{id:string;identityHash:string;approvalId:string;lotId:string;inventoryId:string})=>JSON.stringify([row.id,row.identityHash,row.approvalId,row.lotId,row.inventoryId]);
export async function activeMarkingAdmin(tx:Tx,actor:Actor){
 warehouseAdmin(actor,'stock');
 const active=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND role='ADMIN' AND "isActive" FOR SHARE`;
 if(!active.length)throw new ForbiddenException();
}
export async function markedApprovals(tx:Tx,rows:Map<string,Parsed[]>){
 const skuIds=[...rows.keys()];
 const skus=await tx.marketSku.findMany({where:{id:{in:skuIds}},select:markingSkuSelect});
 const approvals=new Map<string,string>();
 for(const sku of skus){
  const approval=currentMarkingDecision(sku),codes=rows.get(sku.id)!;
  if(!approval||approval.decision!=='REQUIRED'||!approval.gtin||codes.some(code=>code.gtin!==approval.gtin))throw conflict('Марки не соответствуют утверждённому SKU.');
  approvals.set(sku.id,approval.id);
 }
 if(approvals.size!==skuIds.length)throw conflict('Один из вариантов не найден.');
 return approvals;
}
function plan(input:MarkedReceiptInput){
 const normalized=documentInput(input.receipt),{identity,lines}=normalized;
 if(typeof input.externalDocumentId!=='string'||!exactRef.test(input.externalDocumentId)||!Array.isArray(input.markedLines)||input.markedLines.length!==lines.length)
  throw new BadRequestException('Укажите подтверждённую внешнюю накладную и все её маркированные позиции.');
 const rows=new Map<string,Parsed[]>(),seen=new Set<string>();
 for(const row of input.markedLines){
  const skuId=marketKey(row?.skuId),line=lines.find(l=>l.skuId===skuId);
  if(!line||rows.has(skuId)||!Array.isArray(row.codes)||row.codes.length!==line.quantity||row.codes.length>maxCodes)throw conflict('Количество кодов каждой позиции должно совпадать с накладной.');
  const values=row.codes.map(parseLightIndustryMark);
  for(const code of values){if(seen.has(code.identityHash))throw conflict('Марка указана более одного раза.');seen.add(code.identityHash)}
  if(seen.size>maxCodes)throw new BadRequestException('В одной поштучной накладной не более 500 единиц.');
  rows.set(skuId,values);
 }
 const sorted=[...lines].sort((a,b)=>a.skuId<b.skuId?-1:1);
 const scopeHash=markingHash(JSON.stringify([input.externalDocumentId,identity,sorted.map(l=>[l.skuId,l.quantity,l.unitCostMinor,rows.get(l.skuId)!.map(c=>c.codeHash).sort()])]));
 return {...normalized,rows,scopeHash,externalDocumentId:input.externalDocumentId};
}

/** Internal only. The actual existing warehouse receipt transaction handles quantity and marking together. */
export class MarketMarkedReceiptService{
 constructor(private readonly db:PrismaService,private readonly key:Buffer|undefined,private readonly port?:MarketMarkingReceiptPort){}
 async post(actor:Actor,input:MarkedReceiptInput){
  const port=this.port,key=this.key;
  if(!port||!key||key.length!==32)throw notReady();
  warehouseAdmin(actor,'stock');
  const prepared=plan(input);
  const prior=await this.db.$transaction(async tx=>{
   await activeMarkingAdmin(tx,actor);
   return tx.marketReceiptDocument.findUnique({where:{requestKey:input.receipt.requestKey},select:{id:true}});
  });
  let evidence:MarkingReceiptEvidence|undefined;
  // Read only once for a fresh operation. Exact committed replay is resolved wholly in PostgreSQL.
  if(!prior){
   await this.db.$transaction(async tx=>{await activeMarkingAdmin(tx,actor);await markedApprovals(tx,prepared.rows)});
   const start=new Date();
   try{evidence=await port.read({externalDocumentId:prepared.externalDocumentId,scopeHash:prepared.scopeHash,...prepared.identity,
    lines:prepared.lines.map(l=>({skuId:l.skuId,quantity:l.quantity,unitCostMinor:l.unitCostMinor,markCodes:prepared.rows.get(l.skuId)!.map(c=>c.full)}))})}
   catch{throw notReady();}
   if(!evidence||evidence.externalDocumentId!==prepared.externalDocumentId||evidence.scopeHash!==prepared.scopeHash||evidence.ownershipTransferAccepted!==true||
    !(evidence.observedAt instanceof Date)||!Number.isFinite(evidence.observedAt.getTime())||evidence.observedAt<start||evidence.observedAt.getTime()>Date.now()+1000)
    throw conflict('Внешнее принятие точного набора марок не подтверждено.');
  }
  let proofId:string|undefined,approvals:Map<string,string>|undefined;
  const writer:MarkedReceiptWriter={
   begin:tx=>activeMarkingAdmin(tx,actor),
   before:async tx=>{approvals=await markedApprovals(tx,prepared.rows)},
   open:async(tx,documentId)=>{
    if(!evidence||Date.now()-evidence.observedAt.getTime()>ageMs)throw conflict('Доказательство внешнего принятия устарело. Повторите проверку.');
    const proof=await tx.marketMarkedReceiptProof.create({data:{documentId,source:port.source,environment:port.environment,externalDocumentId:prepared.externalDocumentId,
     scopeHash:prepared.scopeHash,observedAt:evidence.observedAt,actorUserId:actor.sub},select:{id:true}});proofId=proof.id;
   },
   lot:async(tx,lot)=>{
    if(!proofId||!approvals)throw conflict('Доказательство прихода недоступно.');
    const approvalId=approvals.get(lot.skuId),codes=prepared.rows.get(lot.skuId);
    if(!approvalId||!codes||codes.length!==lot.quantity)throw conflict('Поштучный состав прихода изменился.');
    // postLot created its exact existing inventory journal and holds that inventory lock.
    const movement=await tx.marketStockMovement.findUnique({where:{receivingLotId:lot.id},select:{kind:true,inventoryId:true,onHandDelta:true,onHandAfter:true,reservedAfter:true,
     inventory:{select:{skuId:true,warehouseId:true}}}});
    if(!movement||movement.kind!=='LOT_RECEIVE'||movement.inventory.skuId!==lot.skuId||movement.inventory.warehouseId!==lot.warehouseId||movement.onHandDelta!==lot.quantity)
     throw conflict('Приходная проводка не совпадает с марками.');
    for(const code of [...codes].sort((a,b)=>a.identityHash.localeCompare(b.identityHash))){
     const identity={id:randomUUID(),identityHash:code.identityHash,approvalId,lotId:lot.id,inventoryId:movement.inventoryId};
     await tx.marketMarkedUnit.create({data:{...identity,receiptProofId:proofId,encryptedCode:encryptMarkCode(code.full,key,markedUnitAad(identity)),actorUserId:actor.sub,
      position:{create:{inventoryId:movement.inventoryId,revision:0}}},select:{id:true}});
    }
   },
   replay:async(tx,documentId)=>{
    const proof=await tx.marketMarkedReceiptProof.findUnique({where:{documentId},select:{source:true,environment:true,externalDocumentId:true,scopeHash:true,
     units:{select:{id:true,identityHash:true,approvalId:true,lotId:true,inventoryId:true,encryptedCode:true,approval:{select:{skuId:true}}}}}});
    if(!proof||proof.source!==port.source||proof.environment!==port.environment||proof.externalDocumentId!==prepared.externalDocumentId||proof.scopeHash!==prepared.scopeHash||
     proof.units.length!==[...prepared.rows.values()].reduce((a,codes)=>a+codes.length,0))throw conflict('Номер относится к другой поштучной накладной.');
    const exact=new Map([...prepared.rows].flatMap(([skuId,codes])=>codes.map(code=>[code.identityHash,{skuId,full:code.full}])));
    for(const unit of proof.units){const scanned=exact.get(unit.identityHash);if(!scanned||scanned.skuId!==unit.approval.skuId||
      scanned.full!==decryptMarkCode(unit.encryptedCode,key,markedUnitAad(unit)))throw conflict('Поштучный состав уже проведённого прихода отличается.');}
   },
  };
  try{return await new MarketReceivingService(this.db).receiveDocument(actor,input.receipt,'stock',writer)}
  catch(e){if((e as {code?:string})?.code==='P2002')throw conflict('Марка или внешняя накладная уже использована. Приход не проведён.');throw e;}
 }
}
