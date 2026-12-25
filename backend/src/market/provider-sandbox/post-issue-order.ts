// All goods must have been handed over together. Equal aggregate quantities across *different*
// issue operations prove neither the date nor the contents of a single final settlement receipt.
import type {Prisma} from '../../generated/prisma/client';
export const issuedRows={
 lines:{select:{inventoryId:true,quantity:true,issuedQuantity:true}},
 movements:{where:{kind:{in:['ISSUE','OFFLINE_ISSUE','COURIER_SEND']}},select:{inventoryId:true,kind:true,operationKey:true,onHandDelta:true,reservedDelta:true}}
} as const satisfies Prisma.MarketOrderSelect;
type Issued=Prisma.MarketOrderGetPayload<{select:typeof issuedRows}>;
export function singleFullIssue(o:Issued){
 const moves=o.movements,op=moves[0]?.operationKey;
 if(!op||moves.length!==o.lines.length||!moves.every(m=>m.kind==='ISSUE'&&m.operationKey===op))return false;
 const map=new Map(moves.map(m=>[m.inventoryId,m]));
 return map.size===o.lines.length&&o.lines.every(line=>{
  const m=map.get(line.inventoryId);
  return line.quantity>0&&line.quantity===line.issuedQuantity&&m?.onHandDelta===-line.quantity&&m.reservedDelta===-line.quantity;
 });
}
