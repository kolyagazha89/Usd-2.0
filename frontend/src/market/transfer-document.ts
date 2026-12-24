export const maxLines=20, maxUnits=1_000_000;
export type Point={id:string;name:string;isActive:boolean};
export type Variant={title:string;sku:{id:string;code:string;variant:string;inventory:{warehouseId:string;onHand:number;reserved:number}[]}};
export type Line={id:string;skuId:string;sku:{code:string;variant:string;product:{title:string}};sentQuantity:number;received:number;returned:number;remaining:number};
export type Document={id:string;createdAt:string;fromId:string;toId:string;from:{name:string};to:{name:string};state:'IN_TRANSIT'|'PARTIAL'|'CLOSED';outcome:null|'RETURNED'|'RECEIVED'|'MIXED';lines:Line[];totals:{sent:number;received:number;returned:number;remaining:number}};
export type Kind='DISPATCH'|'RECEIVE'|'RETURN';
export type Operation={id:string;documentId:string;kind:Kind;fromId:string;toId:string;sequence:number;reason:string;createdAt:string;lines:{lineId:string;skuId:string;quantity:number;remainingAfter:number;movementId:string}[]};
export type Intent={kind:'DISPATCH';fromId:string;toId:string;reason:string;lines:{skuId:string;quantity:number}[]}|{kind:'RECEIVE'|'RETURN';documentId:string;reason:string;lines:{lineId:string;quantity:number}[]};
export type Pending=Intent&{requestKey:string};
export const endpoint='/market/admin/sandbox/transfer-documents';
export const units=(value:string)=>/^\d{1,7}$/.test(value)&&Number(value)>=1&&Number(value)<=maxUnits?Number(value):0;
export const validReason=(reason:string)=>reason.trim().length>0&&reason.trim().length<=240&&!/[\u0000-\u001f\u007f]/u.test(reason);
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const marketKey=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9_-]{1,128}$/i.test(v);
export function isPending(value:unknown):value is Pending{
 if(!value||typeof value!=='object')return false;
 const p=value as Pending;
 if(!uuid.test(String(p.requestKey))||typeof p.reason!=='string'||!validReason(p.reason)||!Array.isArray(p.lines)||!p.lines.length||p.lines.length>maxLines)return false;
 const ids=new Set<string>();
 if(p.kind==='DISPATCH'){if(!marketKey(p.fromId)||!marketKey(p.toId)||p.fromId===p.toId)return false}
 else if(!['RECEIVE','RETURN'].includes(p.kind)||!uuid.test(p.documentId))return false;
 return p.lines.every(l=>{if(!l||typeof l!=='object')return false;const id='skuId' in l?l.skuId:'lineId' in l?l.lineId:'';
 if((p.kind==='DISPATCH')!==('skuId' in l)||(p.kind==='DISPATCH'?!marketKey(id):!uuid.test(id))||ids.has(id)||!Number.isSafeInteger(l.quantity)||l.quantity<1||l.quantity>maxUnits)return false;ids.add(id);return true});
}
export function writeRequest(p:Pending,base=endpoint){
 const {requestKey,reason,lines}=p;
 return p.kind==='DISPATCH'?{path:base,body:{requestKey,fromId:p.fromId,toId:p.toId,reason,lines}}:
  {path:base+'/'+encodeURIComponent(p.documentId)+'/operations',body:{requestKey,kind:p.kind,reason,lines}};
}
export function confirms(p:Pending,op:Operation){
 if(!op||!uuid.test(op.id)||!uuid.test(op.documentId)||op.kind!==p.kind||op.reason!==p.reason||!Number.isSafeInteger(op.sequence)||(p.kind==='DISPATCH'?op.sequence!==0:op.sequence<1)||!Array.isArray(op.lines)||op.lines.length!==p.lines.length)return false;
 if(p.kind==='DISPATCH'?(op.fromId!==p.fromId||op.toId!==p.toId):op.documentId!==p.documentId)return false;
 const read=new Map(op.lines.map(line=>[p.kind==='DISPATCH'?line.skuId:line.lineId,line]));
 return p.lines.every(l=>{const a=read.get('skuId' in l?l.skuId:l.lineId);return a&&uuid.test(a.lineId)&&marketKey(a.skuId)&&uuid.test(a.movementId)&&l.quantity===a.quantity&&Number.isSafeInteger(a.remainingAfter)&&a.remainingAfter>=0});
}
export const actionLabel={DISPATCH:'Отправка',RECEIVE:'Приёмка',RETURN:'Возврат отправителю'};
export const stateLabel=(doc:Document)=>doc.state==='CLOSED'?(doc.outcome==='RETURNED'?'Возвращено':doc.outcome==='MIXED'?'Закрыто: приёмка и возврат':'Принято'):doc.state==='PARTIAL'?'Частично закрыто':'В пути';
