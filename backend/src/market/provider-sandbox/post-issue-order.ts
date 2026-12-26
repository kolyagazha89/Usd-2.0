// Reconstruct the document groups from the immutable operational ledger, not aggregate line counters.
import type {Prisma} from '../../generated/prisma/client';
export const issuedRows={
 lines:{select:{inventoryId:true,quantity:true,issuedQuantity:true}},
 movements:{where:{kind:{in:['ISSUE','OFFLINE_ISSUE','COURIER_SEND']}},take:5001,
  select:{inventoryId:true,kind:true,operationKey:true,onHandDelta:true,reservedDelta:true}}
} as const satisfies Prisma.MarketOrderSelect;
type Issued=Prisma.MarketOrderGetPayload<{select:typeof issuedRows}>;
type Item={inventoryId:string;quantity:number};
export function fullIssueBatches(o:Issued){
 if(!o.lines.length||!o.movements.length||o.movements.length>5000)return null;
 const lines=new Map(o.lines.map(l=>[l.inventoryId,l]));
 if(lines.size!==o.lines.length||o.lines.some(l=>!Number.isSafeInteger(l.quantity)||l.quantity<1||l.issuedQuantity!==l.quantity))return null;
 const batches=new Map<string,Map<string,number>>(),sum=new Map<string,number>();
 for(const m of o.movements){
  const qty=-m.onHandDelta,line=lines.get(m.inventoryId);
  if(!line||m.kind!=='ISSUE'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(m.operationKey)||
     !Number.isSafeInteger(qty)||qty<1||m.reservedDelta!==-qty)return null;
  let batch=batches.get(m.operationKey);
  if(!batch){batch=new Map();batches.set(m.operationKey,batch);}
  if(batch.has(m.inventoryId))return null;
  batch.set(m.inventoryId,qty);
  const total=(sum.get(m.inventoryId)??0)+qty;if(total>line.quantity)return null;sum.set(m.inventoryId,total);
 }
 // Provider documents at most 50 receipts per payment/refund; reserve one for the original prepayment.
 if(batches.size>49||o.lines.some(l=>sum.get(l.inventoryId)!==l.quantity))return null;
 const groups=[...batches.entries()].sort(([a],[b])=>a<b?-1:1).map(([operationKey,items])=>({
  operationKey,items:[...items].sort(([a],[b])=>a<b?-1:1).map(([inventoryId,quantity]):Item=>({inventoryId,quantity}))
 }));
 // Receipt has no USD issue key. Equal groups cannot be distinguished solely via GET responses.
 const signatures=groups.map(g=>JSON.stringify(g.items));
 return {groups,unambiguous:new Set(signatures).size===groups.length};
}
