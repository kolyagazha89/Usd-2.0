const flags=['assemble','submit','reconcile','cancel','dispatch','requestWaybill','downloadWaybill','requestBarcode','downloadBarcode','returnIntake','returnRefusal'] as const;
const states={PACKED:'Посылки собраны',REGISTERING:'Регистрация в СДЭК проверяется',REGISTERED:'Отправление зарегистрировано',CARRIER_CUSTODY_REVIEW:'СДЭК принял отправление, нужна отметка склада',CARRIER_DELIVERY_REVIEW:'СДЭК отметил вручение, склад ещё не сверил передачу',DISPATCHED:'Передача СДЭК учтена',DELIVERED:'Вручение подтверждено СДЭК',NOT_DELIVERED:'Отправление не вручено',CANCELLATION_CHECK:'Отмена ожидает подтверждения',CANCELLED:'СДЭК подтвердил отмену',REVIEW:'Отправление требует сверки'} as const;
const documents=['NOT_REQUESTED','CHECK_REQUIRED','READY_TO_CHECK'] as const;
const carrierCustody=['IN_TRANSIT','AT_PICKUP','DELIVERED','NOT_DELIVERED'];
type DocumentState=(typeof documents)[number];
const reverseRequestFlags=['requestRefusal','requestFullCustomerReturn'] as const;
export type CommercialCourierAction=(typeof flags)[number]|(typeof reverseRequestFlags)[number];
export type CommercialCourierShipment={state:keyof typeof states;reviewCode:string|null;tracking:string|null;carrierState:string|null;carrierStatusAt:string|null;carrierCheckedAt:string|null;dispatchedAt:string|null;confirmedRemoval:boolean;waybill:DocumentState;barcode:DocumentState;refusalRequested?:boolean;clientReturnRequested?:boolean};
export type CommercialCourierState={shipment:CommercialCourierShipment|null;actions:Record<CommercialCourierAction,boolean>};
const object=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
const newlineFree=(value:unknown)=>value===null||typeof value==='string'&&value.length<=160&&!/[\r\n]/.test(value);
const date=(value:unknown)=>value===null||typeof value==='string'&&Number.isFinite(Date.parse(value));
export function commercialCourierTracking(value:unknown){
 return typeof value==='string'&&/^\d{5,24}$/.test(value.trim())?value.trim():null;
}
export function commercialCourierState(value:unknown):CommercialCourierState|null{
 if(!object(value)||!object(value.actions))return null;
 const {shipment}=value as CommercialCourierState;
 const raw=value.actions;
 if(!flags.every(key=>typeof raw[key]==='boolean')||reverseRequestFlags.some(key=>raw[key]!==undefined&&typeof raw[key]!=='boolean'))return null;
 const actions={...raw,requestRefusal:raw.requestRefusal===true,requestFullCustomerReturn:raw.requestFullCustomerReturn===true} as Record<CommercialCourierAction,boolean>;
 if(shipment===null){return [...flags,...reverseRequestFlags].every(key=>key==='assemble'||!actions[key])?{actions,shipment}:null;}
 if(!object(shipment)||typeof shipment.state!=='string'||!Object.hasOwn(states,shipment.state)||typeof shipment.confirmedRemoval!=='boolean'||
    ![shipment.reviewCode,shipment.carrierState].every(newlineFree)||
    ![shipment.carrierStatusAt,shipment.carrierCheckedAt,shipment.dispatchedAt].every(date)||
    (shipment.tracking!==null&&(commercialCourierTracking(shipment.tracking)!==shipment.tracking||shipment.tracking===undefined))||
    !documents.includes(shipment.waybill)||!documents.includes(shipment.barcode)||actions.assemble||
    [shipment.refusalRequested,shipment.clientReturnRequested].some(x=>x!==undefined&&typeof x!=='boolean')||
    actions.requestRefusal&&(shipment.refusalRequested===true||!shipment.dispatchedAt||!['IN_TRANSIT','AT_PICKUP'].includes(shipment.carrierState??''))||
    actions.requestFullCustomerReturn&&(shipment.clientReturnRequested===true||shipment.state!=='DELIVERED')||
    actions.dispatch&&(!shipment.tracking||shipment.dispatchedAt||!carrierCustody.includes(shipment.carrierState??'')||shipment.confirmedRemoval||shipment.state==='DISPATCHED')||
    actions.downloadWaybill&&shipment.waybill!=='READY_TO_CHECK'||actions.downloadBarcode&&shipment.barcode!=='READY_TO_CHECK')return null;
 return {actions,shipment};
}
export function commercialCourierLabel(state:keyof typeof states){return states[state];}
export function commercialCourierWeights(lines:readonly {lineId:string;quantity:number}[],value:Record<string,string>){
 if(!lines.length||lines.length>30||new Set(lines.map(line=>line.lineId)).size!==lines.length||Object.keys(value).length!==lines.length)return null;
 const chosen=[];
 for(const line of lines){
  const raw=value[line.lineId];if(!raw||!/^\d{1,7}$/.test(raw))return null;
  const netWeightGrams=Number(raw),quantity=line.quantity;
  if(netWeightGrams<1||netWeightGrams>2_000_000||!Number.isInteger(quantity)||quantity<1||quantity>25)return null;
  chosen.push({lineId:line.lineId,quantity,netWeightGrams});
 }
 return chosen;
}
