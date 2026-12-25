export type CommercialSearchMode='order'|'usd';
export type CommercialSearch={orderRef?:string;usdId?:string};
export type CommercialOrderFilter=CommercialSearch&{state?:string;warehouseId?:string;receiving?:string;queue?:'ALL'|'RECONCILIATION';cursor?:string};

export function parseCommercialSearch(mode:CommercialSearchMode,value:string):CommercialSearch{
 const raw=value.trim().toLowerCase();if(!raw)return {};
 if(mode==='usd'){
  if(!/^[a-f0-9]{48}$/.test(raw))throw new Error('Вставьте полный USD ID из 48 символов.');
  return {usdId:raw};
 }
 const orderRef=raw.replace(/^[№#]\s*/,'');
 if(!/^[a-f0-9][a-f0-9-]{3,35}$/.test(orderRef))throw new Error('Введите номер заказа или не менее четырёх его символов.');
 return {orderRef};
}
export function commercialSearchFilter(old:CommercialOrderFilter,search:CommercialSearch):CommercialOrderFilter{
 const {orderRef,usdId,cursor,...rest}=old;
 return {...rest,...search};
}
export function commercialFilterCount(filter:CommercialOrderFilter){return [filter.state,filter.warehouseId,filter.receiving].filter(Boolean).length;}
export function commercialStatusTone(code:string,review=false):'warning'|'confirmed'|'muted'|'neutral'{
 if(review||['UNKNOWN','REVIEW','AWAITING_EVIDENCE','AWAITING_CONFIRMATION','SETTLEMENT_PENDING','IN_PROGRESS','LATE_SUCCESS'].includes(code))return 'warning';
 if(['VERIFIED_PAID','FUNDS_CONFIRMED','REGISTERED','PREPAYMENT_REGISTERED','RESERVED','ISSUED','ASSEMBLED','PARTIAL_REGISTERED','FULL_REGISTERED'].includes(code))return 'confirmed';
 if(['CANCELLED','EXPIRED','REFUNDED','VERIFIED_UNPAID','NOT_SENT','NOT_STARTED','NOT_CONNECTED','NOT_REQUIRED','CLOSED','RELEASED'].includes(code))return 'muted';
 return 'neutral';
}
