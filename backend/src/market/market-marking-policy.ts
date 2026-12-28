import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {BadRequestException,ConflictException,ServiceUnavailableException} from '@nestjs/common';
import {Prisma} from '../generated/prisma/client';

// Standard light-industry GS1 mark format only. Never infer separators, repair a
// scan, treat an EAN/SKU as a mark, or interpret structural validity as issuance.
const GS='\x1d';
export const markCodeInvalid=()=>new BadRequestException('Нужен полный код маркировки Data Matrix с разделителями GS.');
export const validMarkGtin=(value:unknown):value is string=>{
 if(typeof value!=='string'||!/^\d{14}$/.test(value)||/^0{14}$/.test(value))return false;
 let sum=0;for(let i=0;i<13;i++)sum+=Number(value[i])*(i%2===0?3:1);
 return (10-sum%10)%10===Number(value[13]);
};
export const markingHash=(value:string)=>createHash('sha256').update(value,'utf8').digest('hex');
export function parseLightIndustryMark(value:unknown){
 if(typeof value!=='string'||value.length>90)throw markCodeInvalid();
 const full=value.startsWith(']d2')?value.slice(3):value;
 // Use positional matching so a literal substring '91' inside a serial is not a separator.
 const parts=full.split(GS),first=parts[0],key=parts[1],proof=parts[2];
 const identity=/^01(\d{14})21([!-~]{13})$/.exec(first);
 if(parts.length!==3||!identity||!validMarkGtin(identity[1])||!/^91[!-~]{4}$/.test(key)||!/^92[!-~]{44}$/.test(proof))throw markCodeInvalid();
 const gtin=identity[1];
 return {full,gtin,identityHash:markingHash('USD:LIGHT:01'+gtin+'21'+identity[2]),codeHash:markingHash(full)};
}
function encryptionKey(key:Buffer|undefined){
 if(!key||key.length!==32)throw new ServiceUnavailableException('Безопасное хранилище маркировки не настроено.');
 return key;
}
export function encryptMarkCode(value:string,key:Buffer|undefined,aad:string){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',encryptionKey(key),iv);
 cipher.setAAD(Buffer.from(aad,'utf8'));
 const encrypted=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
 return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),encrypted.toString('base64url')].join('.');
}
export function decryptMarkCode(value:string,key:Buffer|undefined,aad:string){
 try{
  const [version,iv0,tag0,code0,...extra]=value.split('.');
  if(version!=='v1'||extra.length)throw Error();
  const iv=Buffer.from(iv0,'base64url'),tag=Buffer.from(tag0,'base64url');
  if(iv.length!==12||tag.length!==16)throw Error();
  const cipher=createDecipheriv('aes-256-gcm',encryptionKey(key),iv);cipher.setAAD(Buffer.from(aad,'utf8'));cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(Buffer.from(code0,'base64url')),cipher.final()]).toString('utf8');
 }catch{throw new ConflictException('Код маркировки требует защищённой сверки.');}
}
export const markingSkuSelect={id:true,code:true,variant:true,color:true,size:true,productId:true,
 product:{select:{title:true,category:true}},markingApprovals:{take:1,orderBy:{revision:'desc'},select:{id:true,decision:true,gtin:true,factsHash:true,revision:true}}} as const satisfies Prisma.MarketSkuSelect;
export type MarkingSku=Prisma.MarketSkuGetPayload<{select:typeof markingSkuSelect}>;
export const markingFacts=(sku:Pick<MarkingSku,'id'|'code'|'variant'|'color'|'size'|'productId'|'product'>)=>
 markingHash(JSON.stringify([sku.id,sku.code,sku.variant,sku.color,sku.size,sku.productId,sku.product.title,sku.product.category]));
export function currentMarkingDecision(sku:MarkingSku){
 const approval=sku.markingApprovals[0];
 if(!approval||approval.factsHash!==markingFacts(sku)||!['REQUIRED','NOT_REQUIRED'].includes(approval.decision))return null;
 return approval;
}
// Caller holds sorted product and SKU shares/updates. Until transport, marked
// stock/cash/return transitions and real permissive checks are integrated, even
// classified REQUIRED products are not eligible for real sale or first charge.
export async function assertCommercialMarkingEligibility(tx:Prisma.TransactionClient,skuIds:readonly string[]){
 const ids=[...new Set(skuIds)];
 if(!ids.length)throw new ConflictException('В заказе нет товара.');
 const items=await tx.marketSku.findMany({where:{id:{in:ids}},select:markingSkuSelect});
 if(items.length!==ids.length||items.some(sku=>currentMarkingDecision(sku)?.decision!=='NOT_REQUIRED'))
  throw new ConflictException('Для товара не подтверждена готовность обязательной маркировки. Оформление недоступно.');
}
// Optional downstream guard for quantity-only receipt, transfer, count/writeoff.
// A historical marked approval also blocks when catalog facts have since changed.
export async function assertOrdinaryStockHasNoMarkedUnits(tx:Prisma.TransactionClient,skuIds:readonly string[]){
 const ids=[...new Set(skuIds)];if(!ids.length)return;
 const marked=await tx.marketSkuMarkingApproval.findFirst({where:{skuId:{in:ids},decision:'REQUIRED'},select:{id:true}});
 if(marked)throw new ConflictException('Для маркированного товара требуется поштучный документ.');
}

// Resolve exact inventory references and acquire SKU locks before a quantity-only writer.
export async function assertOrdinaryInventoriesHaveNoMarkedUnits(tx:Prisma.TransactionClient,inventoryIds:readonly string[]){
 const ids=[...new Set(inventoryIds)];if(!ids.length)return;
 const rows=await tx.marketInventory.findMany({where:{id:{in:ids}},select:{skuId:true,id:true}});
 if(rows.length!==ids.length)throw new ConflictException('Складская позиция не найдена.');
 const skuIds=[...new Set(rows.map(row=>row.skuId))].sort();
 await tx.$queryRaw`SELECT id FROM "MarketSku" WHERE id IN (${Prisma.join(skuIds)}) ORDER BY id FOR SHARE`;
 await assertOrdinaryStockHasNoMarkedUnits(tx,skuIds);
}

// Future marked reserve admission only. Caller already owns the product/SKU and inventory
// locks and must also run the separate provider/fiscal launch gates. This helper does NOT
// enable marked sales: the current commercial admission still rejects REQUIRED.
export async function assertProductionMarkedStockReady(tx:Prisma.TransactionClient,scope:{skuId:string;inventoryId:string;warehouseId:string;quantity:number}){
 const sku=await tx.marketSku.findUnique({where:{id:scope.skuId},select:markingSkuSelect});
 const approval=sku&&currentMarkingDecision(sku);
 const stock=await tx.marketInventory.findUnique({where:{id:scope.inventoryId},select:{skuId:true,warehouseId:true,onHand:true,reserved:true}});
 if(!approval||approval.decision!=='REQUIRED'||!approval.gtin||!stock||stock.skuId!==scope.skuId||stock.warehouseId!==scope.warehouseId||
  !Number.isSafeInteger(scope.quantity)||scope.quantity<1||stock.onHand-stock.reserved<scope.quantity)throw new ConflictException('Поштучный склад не готов к резерву.');
 const linked=await tx.marketMarkedUnitPosition.count({where:{inventoryId:scope.inventoryId,transitLineId:null,
  unit:{approval:{skuId:scope.skuId,gtin:approval.gtin},receiptProof:{environment:'PRODUCTION'}}}});
 const all=await tx.marketMarkedUnitPosition.count({where:{inventoryId:scope.inventoryId}});
 if(linked!==stock.onHand||all!==stock.onHand)throw new ConflictException('Нет подтверждённых производственных марок для всего остатка.');
 return {approvalId:approval.id};
}
