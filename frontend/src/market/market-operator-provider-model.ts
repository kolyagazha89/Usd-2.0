type Operation={available:boolean;existing:boolean;version:number};
type RefundCapability=Operation&{totalMinor:number;carrierCancellation?:'CONFIRMED'|'BLOCKED'};
export type ProviderOperations={test:true;orderId:string;state:'HELD'|'TEST_PAID'|'CANCELLED'|'EXPIRED';providerOrder:boolean;cdekOrder:boolean;refund:RefundCapability|null;shipment:Operation|null};
export type ProviderRefund={state:'SUBMITTED'|'PENDING'|'SUCCEEDED'|'CANCELED'|'REVIEW';fiscalState:'UNVERIFIED'|'AWAITING'|'REGISTERED'|'REVIEW';totalMinor:number;applied:boolean};
export type ProviderShipment={documentsEnabled?:boolean;handoverEnabled?:boolean;state:'SUBMITTED'|'UNKNOWN'|'ACKNOWLEDGED'|'TRACKING'|'REVIEW';sellerReference:string;providerId:string|null;trackingNumber:string|null;carrierState:'REGISTERED'|'AT_PICKUP'|'IN_TRANSIT'|'DELIVERED'|'NOT_DELIVERED'|'UNKNOWN'|null;observedAt:string|null;carrierStatus?:string|null};
const object=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const integer=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
export const shipmentCandidate=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
function operation(x:unknown):Operation|null{
 if(!object(x)||typeof x.available!=='boolean'||typeof x.existing!=='boolean'||x.available&&x.existing||!integer(x.version,1,2147483647))return null;
 return {available:x.available,existing:x.existing,version:x.version};
}
export function providerOperations(raw:unknown,orderId:string):ProviderOperations|null{
 if(!object(raw)||raw.test!==true||raw.orderId!==orderId||typeof raw.providerOrder!=='boolean'||typeof raw.cdekOrder!=='boolean'||!['HELD','TEST_PAID','CANCELLED','EXPIRED'].includes(raw.state as string))return null;
 const r=operation(raw.refund),s=operation(raw.shipment);
 const carrier=object(raw.refund)?raw.refund.carrierCancellation:undefined;
 if(carrier!==undefined&&(carrier!=='CONFIRMED'&&carrier!=='BLOCKED'||!raw.cdekOrder||s?.available))return null;
 if(raw.refund!==null&&(!r||!object(raw.refund)||!integer(raw.refund.totalMinor,1,100100000))||raw.shipment!==null&&!s)return null;
 if(r&&!raw.providerOrder||s&&(!raw.providerOrder||!raw.cdekOrder)||raw.state!=='TEST_PAID'&&(r?.available||s?.available))return null;
 if(r&&s&&r.version!==s.version)return null;
 // Creation cannot be offered alongside the other operation's durable intent.
 if(r?.existing&&s?.available||s?.existing&&(r?.existing&&carrier===undefined||r?.available&&carrier!=='CONFIRMED'))return null;
 const refund:RefundCapability|null=r&&object(raw.refund)?{...r,totalMinor:raw.refund.totalMinor as number,...(carrier===undefined?{}:{carrierCancellation:carrier as 'CONFIRMED'|'BLOCKED'})}:null;
 return {test:true,orderId,state:raw.state as ProviderOperations['state'],providerOrder:raw.providerOrder,cdekOrder:raw.cdekOrder,refund,shipment:s};
}
export function providerRefund(raw:unknown,totalMinor:number):ProviderRefund|null{
 if(!object(raw)||raw.test!==true||raw.currency!=='RUB'||raw.totalMinor!==totalMinor||!integer(totalMinor,1,100100000)||!['SUBMITTED','PENDING','SUCCEEDED','CANCELED','REVIEW'].includes(raw.state as string)||!['UNVERIFIED','AWAITING','REGISTERED','REVIEW'].includes(raw.fiscalState as string)||typeof raw.applied!=='boolean'||raw.applied&&(!['SUCCEEDED','REVIEW'].includes(raw.state as string)||!['REGISTERED','REVIEW'].includes(raw.fiscalState as string)))return null;
 return {state:raw.state as ProviderRefund['state'],fiscalState:raw.fiscalState as ProviderRefund['fiscalState'],totalMinor,applied:raw.applied};
}
export function providerShipment(raw:unknown,orderId:string):ProviderShipment|null{
 if(!object(raw)||raw.test!==true||raw.orderId!==orderId||!['SUBMITTED','UNKNOWN','ACKNOWLEDGED','TRACKING','REVIEW'].includes(raw.state as string)||typeof raw.sellerReference!=='string'||!/^USDT-[a-f0-9]{32}$/.test(raw.sellerReference))return null;
 if(raw.providerId!==null&&!shipmentCandidate(raw.providerId)||raw.trackingNumber!==null&&(typeof raw.trackingNumber!=='string'||!/^\d{5,24}$/.test(raw.trackingNumber))||raw.carrierState!==null&&!['REGISTERED','AT_PICKUP','IN_TRANSIT','DELIVERED','NOT_DELIVERED','UNKNOWN'].includes(raw.carrierState as string)||raw.observedAt!==null&&(typeof raw.observedAt!=='string'||!Number.isFinite(Date.parse(raw.observedAt))))return null;
 if(raw.carrierStatus!==undefined&&raw.carrierStatus!==null&&(typeof raw.carrierStatus!=='string'||!/^[A-Z0-9_]{1,96}$/.test(raw.carrierStatus)))return null;
 if(raw.state==='TRACKING'&&(!raw.providerId||!raw.trackingNumber||!raw.carrierState||!raw.observedAt)||raw.state==='ACKNOWLEDGED'&&!raw.providerId)return null;
 return {documentsEnabled:raw.documentsEnabled===true,handoverEnabled:raw.handoverEnabled===true,state:raw.state as ProviderShipment['state'],sellerReference:raw.sellerReference,providerId:raw.providerId as string|null,trackingNumber:raw.trackingNumber as string|null,carrierState:raw.carrierState as ProviderShipment['carrierState'],observedAt:raw.observedAt as string|null,carrierStatus:raw.carrierStatus as string|null|undefined};
}
export type OperatorSnapshot={capability:ProviderOperations;refund:ProviderRefund|null;shipment:ProviderShipment|null};
export type OperatorAction='refund-start'|'refund-apply'|'refund-reconcile'|'shipment-start'|'shipment-reconcile';
export function canOperatorAct(s:OperatorSnapshot,action:OperatorAction){
 const {capability:c,refund:r,shipment:h}=s;
 const carrierReady=!h?(c.refund?.carrierCancellation===undefined):c.refund?.carrierCancellation==='CONFIRMED'&&h.state==='TRACKING'&&h.carrierState==='UNKNOWN'&&h.carrierStatus==='REMOVED';
 switch(action){
  case 'refund-start':return c.state==='TEST_PAID'&&c.refund?.available===true&&!r&&carrierReady;
  case 'refund-apply':return c.state==='TEST_PAID'&&c.refund?.existing===true&&r?.state==='SUCCEEDED'&&r.fiscalState==='REGISTERED'&&!r.applied&&carrierReady;
  case 'refund-reconcile':return c.refund?.existing===true&&!!r;
  case 'shipment-start':return c.state==='TEST_PAID'&&c.shipment?.available===true&&!r&&!h;
  case 'shipment-reconcile':return c.shipment?.existing===true&&!!h;
 }
}
/** A prior positive intent cannot disappear in a later or malformed capability/read. */
export function coherentSnapshot(current:OperatorSnapshot,prior?:OperatorSnapshot|null){
 const {capability:c,refund:r,shipment:h}=current;
 if(Boolean(c.refund?.existing)!==Boolean(r)||Boolean(c.shipment?.existing)!==Boolean(h))return false;
 if(prior?.refund&&!r||prior?.shipment&&!h)return false;
 if(r&&(c.refund?.totalMinor!==r.totalMinor||r.applied&&c.state!=='CANCELLED'||!r.applied&&c.state==='CANCELLED'))return false;
 if(prior?.refund&&r&&(prior.refund.totalMinor!==r.totalMinor||prior.refund.applied&&!r.applied))return false;
 if(prior?.shipment&&h&&(prior.shipment.sellerReference!==h.sellerReference||prior.shipment.providerId&&prior.shipment.providerId!==h.providerId||prior.shipment.trackingNumber&&prior.shipment.trackingNumber!==h.trackingNumber))return false;
 return true;
}
