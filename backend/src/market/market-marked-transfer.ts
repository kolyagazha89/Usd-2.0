import {BadRequestException,ConflictException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey} from './market-reservation.service';
import {MarketTransferDocumentService,type MarkedTransferWriter,type TransferMarkScope} from './market-transfer-document.service';
import {activeMarkingAdmin,markedApprovals,markedUnitAad,type MarketMarkingReceiptPort} from './market-marked-receipt';
import {decryptMarkCode,parseLightIndustryMark} from './market-marking-policy';

type Actor=AuthenticatedRequest['user'];type Parsed=ReturnType<typeof parseLightIndustryMark>;
type MarkedDispatch={fromId:string;toId:string;reason:string;requestKey:string;lines:{skuId:string;codes:unknown[]}[]};
type MarkedIntake={kind:'RECEIVE'|'RETURN';reason:string;requestKey:string;lines:{lineId:string;codes:unknown[]}[]};
type Stock={id:string;skuId:string;onHand:number;reserved:number};
const conflict=(message:string)=>new ConflictException(message),maxUnits=500;
const unitSelect={id:true,identityHash:true,encryptedCode:true,approvalId:true,lotId:true,inventoryId:true,
 approval:{select:{skuId:true,gtin:true}},receiptProof:{select:{environment:true,source:true}},claim:{select:{unitId:true}},
 position:{select:{inventoryId:true,transitLineId:true,revision:true}}} as const satisfies Prisma.MarketMarkedUnitSelect;
type Unit=Prisma.MarketMarkedUnitGetPayload<{select:typeof unitSelect}>;
function plan<T>(lines:T[],key:(line:T)=>string,codes:(line:T)=>unknown){
 if(!Array.isArray(lines)||!lines.length||lines.length>20)throw new BadRequestException('Укажите 1–20 позиций с марками.');
 const groups=new Map<string,Parsed[]>(),seen=new Set<string>();
 for(const row of lines){
  const id=marketKey(key(row)),raw=codes(row);
  if(groups.has(id)||!Array.isArray(raw)||!raw.length||raw.length>maxUnits)throw conflict('В каждой позиции нужен отдельный полный набор марок.');
  const parsed=raw.map(parseLightIndustryMark);
  for(const item of parsed){if(seen.has(item.identityHash))throw conflict('Один код нельзя переместить дважды.');seen.add(item.identityHash)}
  if(seen.size>maxUnits)throw new BadRequestException('В одном перемещении не более 500 единиц.');
  groups.set(id,parsed);
 }
 return groups;
}
function writer(actor:Actor,key:Buffer,port:MarketMarkingReceiptPort,groups:Map<string,Parsed[]>):MarkedTransferWriter{
 let scope:TransferMarkScope|undefined,selected=new Map<string,Unit[]>();
 const all=[...groups].flatMap(([group,values])=>values.map(value=>({group,...value})));
 function checked(unit:Unit,expected:Parsed){
  if(!unit.receiptProof||unit.receiptProof.environment!==port.environment||unit.receiptProof.source!==port.source||unit.approval.gtin!==expected.gtin||
   decryptMarkCode(unit.encryptedCode,key,markedUnitAad(unit))!==expected.full)throw conflict('Марка не подтверждена принятой накладной.');
 }
 return {
  begin:tx=>activeMarkingAdmin(tx,actor),
  before:async(tx,operation)=>{
   scope=operation;selected=new Map();
   const available=new Map<string,Parsed[]>();
   for(const row of operation.rows){const codes=groups.get(row.key);if(!codes||codes.length!==row.quantity)throw conflict('Количество марок и позиция накладной различаются.');available.set(row.skuId,codes)}
   if(available.size!==groups.size)throw conflict('Поштучный состав перемещения изменился.');
   await markedApprovals(tx,available);
   const ids=operation.rows.map(row=>row.skuId);
   // Lock quantity rows before individual units, in canonical SKU order.
   const stocks=await tx.$queryRaw<Stock[]>`SELECT id,"skuId","onHand",reserved FROM "MarketInventory" WHERE "warehouseId"=${operation.warehouseId}
     AND "skuId" IN (${Prisma.join(ids)}) ORDER BY "skuId" FOR UPDATE`;
   const bySku=new Map(stocks.map(stock=>[stock.skuId,stock]));
   for(const stock of stocks){const unitCount=await tx.marketMarkedUnitPosition.count({where:{inventoryId:stock.id,transitLineId:null}});
    if(unitCount!==stock.onHand||stock.reserved>stock.onHand)throw conflict('Поштучные и количественные остатки не совпадают. Нужна инвентаризация.');}
   const candidates=await tx.marketMarkedUnit.findMany({where:{identityHash:{in:all.map(value=>value.identityHash)}},select:{id:true}});
   if(candidates.length!==all.length)throw conflict('Один из кодов отсутствует в принятом складе.');
   await tx.$queryRaw`SELECT id FROM "MarketMarkedUnit" WHERE id IN (${Prisma.join(candidates.map(u=>u.id))}) ORDER BY id FOR UPDATE`;
   const units=await tx.marketMarkedUnit.findMany({where:{id:{in:candidates.map(u=>u.id)}},select:unitSelect});
   const mapped=new Map(units.map(unit=>[unit.identityHash,unit]));
   for(const row of operation.rows){
    const stock=bySku.get(row.skuId),values=groups.get(row.key)!;
    if(operation.kind==='DISPATCH'&&(!stock||stock.onHand-stock.reserved<row.quantity))throw conflict('Свободного остатка не хватает.');
    const admitted=values.map(code=>{
     const unit=mapped.get(code.identityHash);if(!unit)throw conflict('Марка не найдена.');checked(unit,code);
     if(unit.claim||unit.approval.skuId!==row.skuId||!unit.position||
      (operation.kind==='DISPATCH'?(unit.position.inventoryId!==stock?.id||unit.position.transitLineId!==null):
       (unit.position.transitLineId!==row.lineId||unit.position.inventoryId!==null)))throw conflict('Марка находится в другой позиции, уже закреплена или недоступна.');
     return unit;
    });selected.set(row.skuId,admitted);
   }
  },
  record:async(tx,entry)=>{
   if(!scope||scope.kind!==entry.kind)throw conflict('Поштучный документ требует сверки.');
   const movement=await tx.marketStockMovement.findUnique({where:{id:entry.movementId},select:{onHandAfter:true,inventory:{select:{skuId:true,warehouseId:true}}}});
   const units=movement?selected.get(movement.inventory.skuId):undefined;
   if(!movement||movement.inventory.warehouseId!==scope.warehouseId||!units||units.length!==entry.quantity)throw conflict('Проводка перемещения не соответствует маркам.');
   for(const unit of units){
    const position=unit.position!,revision=position.revision+1;
    const changed=await tx.marketMarkedUnitPosition.updateMany({where:{unitId:unit.id,revision:position.revision,inventoryId:position.inventoryId,transitLineId:position.transitLineId},
     data:{revision,inventoryId:entry.kind==='DISPATCH'?null:entry.inventoryId,transitLineId:entry.kind==='DISPATCH'?entry.lineId:null}});
    if(changed.count!==1)throw conflict('Место марки изменилось. Накладная не проведена.');
    await tx.marketMarkedTransferEvent.create({data:{unitId:unit.id,revision,movementId:entry.movementId,kind:entry.kind}});
   }
   const counted=await tx.marketMarkedUnitPosition.count({where:{inventoryId:entry.inventoryId,transitLineId:null}});
   if(counted!==movement.onHandAfter)throw conflict('Поштучная проводка расходится с остатками.');
  },
  replay:async(tx,operationId)=>{
   const events=await tx.marketMarkedTransferEvent.findMany({where:{operationLine:{operationId}},select:{kind:true,unit:{select:unitSelect},
    operationLine:{select:{lineId:true,line:{select:{skuId:true}}}}}});
   if(events.length!==all.length)throw conflict('Этот номер уже относится к другой поштучной накладной.');
   const expected=new Map(all.map(item=>[item.identityHash,item]));
   for(const event of events){const value=expected.get(event.unit.identityHash),group=event.kind==='DISPATCH'?event.operationLine.line.skuId:event.operationLine.lineId;
    if(!value||value.group!==group)throw conflict('Поштучный состав ранее проведённого движения отличается.');checked(event.unit,value);expected.delete(event.unit.identityHash);}
  },
 };
}

/** Internal only: real stock movement preserves unit identity; no statutory sale/return/writeoff implied. */
export class MarketMarkedTransferService{
 constructor(private readonly db:PrismaService,private readonly key:Buffer|undefined,private readonly acceptedReceiptPort?:MarketMarkingReceiptPort){}
 private hook(actor:Actor,groups:Map<string,Parsed[]>){
  if(!this.key||this.key.length!==32||!this.acceptedReceiptPort)throw new ServiceUnavailableException('Проверка принятой маркированной накладной не подключена.');
  return writer(actor,this.key,this.acceptedReceiptPort,groups);
 }
 async dispatch(actor:Actor,input:MarkedDispatch){
  const groups=plan(input.lines,line=>line.skuId,line=>line.codes);
  return new MarketTransferDocumentService(this.db).dispatch(actor,{fromId:input.fromId,toId:input.toId,reason:input.reason,requestKey:input.requestKey,
   lines:[...groups].map(([skuId,codes])=>({skuId,quantity:codes.length}))},'stock',this.hook(actor,groups));
 }
 async intake(actor:Actor,documentId:string,input:MarkedIntake){
  const groups=plan(input.lines,line=>line.lineId,line=>line.codes);
  return new MarketTransferDocumentService(this.db).postOperation(actor,documentId,{kind:input.kind,reason:input.reason,requestKey:input.requestKey,
   lines:[...groups].map(([lineId,codes])=>({lineId,quantity:codes.length}))},'stock',this.hook(actor,groups));
 }
}
