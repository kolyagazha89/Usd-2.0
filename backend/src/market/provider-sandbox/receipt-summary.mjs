import {isDeepStrictEqual} from 'node:util';
// Receipt list responses can omit documented optional fields (the official list example
// omits settlements and tax_system_code). Detail remains the evidence; never copy values
// into the detail from the request or summary. A present contradictory summary is a conflict.
export function pairReceiptSummary(summary,detail){
 if(!detail||summary?.id!==detail.id||
  ['type','payment_id','refund_id'].some(k=>!isDeepStrictEqual(summary[k],detail[k])))return 'REVIEW';
 if(summary.status!==detail.status)return 'AWAITING';
 if(!isDeepStrictEqual(summary.items,detail.items))return 'REVIEW';
 for(const key of ['settlements','tax_system_code','fiscal_storage_number','fiscal_document_number','fiscal_attribute','registered_at','fiscal_provider_id']){
  if(Object.hasOwn(summary,key)&&!isDeepStrictEqual(summary[key],detail[key]))return 'REVIEW';
 }
 return null;
}
