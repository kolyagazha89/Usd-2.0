export const commercialOrdersPath='/market/admin/commercial/orders';
const flags=['paymentReconcile','prepaymentRefresh','assemble','handover','settlementDispatch','settlementReconcile','cancelBeforeIssue','returnIntake'] as const;
export type CommercialActionLine={lineId:string;skuCode:string;quantity:number;returnableQuantity:number};
export type CommercialActionRefund={id:string;sequence:number;dispatch:boolean;reconcile:boolean;externalEvidence?:boolean;externalAdjudicationAvailable?:boolean;dispositionLineIds:string[];dispositionLines?:{lineId:string;skuCode:string;quantity:number}[]};
export type CommercialActionState=Record<(typeof flags)[number],boolean>&{handoverId:string|null;orderLines:CommercialActionLine[];refunds:CommercialActionRefund[]};
export type CommercialPickupScope={warehouseId:string;stageId:string|null};
export type CommercialPickupOrder={id:string;location:string;method:'PICKUP'|'EVENT';items:{id:string;title:string;variant:string;quantity:number;issuedQuantity:number}[]};
export type CommercialPickupPreview={orders:CommercialPickupOrder[];expiresAt:string};
const object=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
const string=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=512;
const id=(value:unknown):value is string=>string(value)&&/^[A-Za-z0-9_-]{1,120}$/.test(value);
const positive=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0;
const nonNegative=(value:unknown):value is number=>value===0||positive(value);
const unique=(values:string[])=>new Set(values).size===values.length;
export function marketCommercialAdminAvailable(realStock:boolean,sandbox:boolean,data:unknown){
 return realStock&&!sandbox&&object(data)&&data.available===true;
}
export function readCommercialActionState(raw:unknown):CommercialActionState|null{
 if(!object(raw)||!flags.every(flag=>typeof raw[flag]==='boolean')||(raw.handoverId!==null&&!id(raw.handoverId))||
  !Array.isArray(raw.orderLines)||!Array.isArray(raw.refunds))return null;
 const {orderLines,refunds}=raw as CommercialActionState;
 if(!orderLines.every(line=>object(line)&&id(line.lineId)&&string(line.skuCode)&&positive(line.quantity)&&nonNegative(line.returnableQuantity)&&line.returnableQuantity<=line.quantity)||!unique(orderLines.map(line=>line.lineId)))return null;
 if(!refunds.every(refund=>object(refund)&&id(refund.id)&&positive(refund.sequence)&&typeof refund.dispatch==='boolean'&&typeof refund.reconcile==='boolean'&&(refund.externalEvidence===undefined||typeof refund.externalEvidence==='boolean')&&(refund.externalAdjudicationAvailable===undefined||typeof refund.externalAdjudicationAvailable==='boolean')&&(!refund.externalAdjudicationAvailable||refund.externalEvidence===true)&&Array.isArray(refund.dispositionLineIds)&&(!refund.externalEvidence||!refund.dispatch&&!refund.reconcile&&refund.dispositionLineIds.length===0)&&refund.dispositionLineIds.every(id)&&unique(refund.dispositionLineIds)&&(refund.dispositionLines===undefined||Array.isArray(refund.dispositionLines)&&refund.dispositionLines.length===refund.dispositionLineIds.length&&refund.dispositionLines.every(line=>object(line)&&id(line.lineId)&&string(line.skuCode)&&positive(line.quantity)&&refund.dispositionLineIds.includes(line.lineId))&&unique(refund.dispositionLines.map(line=>line.lineId))))||!unique(refunds.map(refund=>refund.id)))return null;
 return raw as CommercialActionState;
}
export function selectCommercialReturnLines(lines:readonly CommercialActionLine[],values:Record<string,string>){
 const map=new Map(lines.map(line=>[line.lineId,line.returnableQuantity]));
 const selected=[];
 for(const [lineId,value] of Object.entries(values)){
  if(value===''||value==='0')continue;
  if(!/^[1-9]\d*$/.test(value))return null;
  const quantity=Number(value);
  if(!Number.isSafeInteger(quantity)||quantity>(map.get(lineId)??0))return null;
  selected.push({lineId,quantity});
 }
 return selected;
}
export type CustodyAction='HANDOVER'|'CARRIER_DISPATCH'|'CANCEL_BEFORE_ISSUE'|'RETURN_INTAKE'|'RESTOCK'|'SCRAP'|'EXTERNAL_REFUND_ADJUDICATION';
export type CustodyAttempt={orderRef:string;requestKey:string;action:CustodyAction;refundId?:string;lineId?:string;amountMinor?:number};
const requestPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const actions=new Set(['HANDOVER','CARRIER_DISPATCH','CANCEL_BEFORE_ISSUE','RETURN_INTAKE','RESTOCK','SCRAP','EXTERNAL_REFUND_ADJUDICATION']);
export function isCustodyAttempt(value:unknown):value is CustodyAttempt{
 if(!object(value)||!id(value.orderRef)||typeof value.requestKey!=='string'||!requestPattern.test(value.requestKey)||typeof value.action!=='string'||!actions.has(value.action))return false;
 if(value.action==='EXTERNAL_REFUND_ADJUDICATION')return id(value.refundId)&&value.lineId===undefined&&positive(value.amountMinor)&&Object.keys(value).every(key=>['orderRef','requestKey','action','refundId','amountMinor'].includes(key));
 if(value.amountMinor!==undefined)return false;
 return value.action==='RESTOCK'||value.action==='SCRAP'?id(value.refundId)&&id(value.lineId):value.refundId===undefined&&value.lineId===undefined;
}
export function custodyReadbackPath(attempt:CustodyAttempt){
 if(attempt.action==='EXTERNAL_REFUND_ADJUDICATION')return `${commercialOrdersPath}/${encodeURIComponent(attempt.orderRef)}/refunds/${encodeURIComponent(attempt.refundId!)}/external-evidence/submitted/${encodeURIComponent(attempt.requestKey)}`;
 if(attempt.action==='CARRIER_DISPATCH')return `${commercialOrdersPath}/${encodeURIComponent(attempt.orderRef)}/delivery/requests/${encodeURIComponent(attempt.requestKey)}`;
 const query=new URLSearchParams({action:attempt.action});
 if(attempt.refundId&&attempt.lineId){query.set('refundId',attempt.refundId);query.set('lineId',attempt.lineId);}
 return `${commercialOrdersPath}/${encodeURIComponent(attempt.orderRef)}/requests/${encodeURIComponent(attempt.requestKey)}?${query}`;
}
export function isRecordedCustody(value:unknown){return object(value)&&value.result==='RECORDED';}
export function readCommercialPickupPreview(value:unknown,scope:CommercialPickupScope,expected?:string):CommercialPickupPreview|null{
 if(!object(value)||typeof value.expiresAt!=='string'||!Array.isArray(value.orders)||'simulation' in value)return null;
 const typed=value as CommercialPickupPreview;
 if(!typed.orders.length||!typed.orders.every(order=>object(order)&&id(order.id)&&string(order.location)&&order.method===(scope.stageId?'EVENT':'PICKUP')&&
  Array.isArray(order.items)&&order.items.length>0&&order.items.every(line=>object(line)&&id(line.id)&&string(line.title)&&typeof line.variant==='string'&&positive(line.quantity)&&line.issuedQuantity===0)&&unique(order.items.map(line=>line.id)))||!unique(typed.orders.map(order=>order.id)))return null;
 const orders=expected?typed.orders.filter(order=>order.id===expected):typed.orders;
 return orders.length?{expiresAt:typed.expiresAt,orders}:null;
}
