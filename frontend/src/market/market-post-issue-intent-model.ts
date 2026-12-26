export type PostIssueKind='SETTLEMENT'|'PARTIAL_REFUND';
export type PostIssueState='READY'|'BLOCKED'|'SUBMITTED'|'AWAITING'|'OBSERVED'|'REGISTERED'|'VERIFIED';
export type PostIssueTarget={kind:PostIssueKind;id:string;expectedTotalMinor?:number;quantity?:number;operationKey?:string;orderTotalMinor?:number};
type Terms={version:number;totalMinor:number;currency:'RUB'};
export type PostIssueCapability={state:Exclude<PostIssueState,'AWAITING'>;eligible:boolean;existing:boolean;canReconcile:boolean;terms:Terms|null;hintReceived:boolean};
export type PostIssueReceipt={state:Exclude<PostIssueState,'READY'|'BLOCKED'>;totalMinor:number;hintReceived:boolean;existing?:boolean};
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const int=(value:unknown,min:number,max:number):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=min&&value<=max;
function identity(raw:unknown,target:PostIssueTarget):raw is Record<string,unknown>{
 return object(raw)&&raw.test===true&&raw.kind===target.kind&&raw.targetId===target.id&&(target.operationKey===undefined?raw.operationKey===undefined:target.kind==='SETTLEMENT'&&raw.operationKey===target.operationKey&&int(target.quantity,1,1000000)&&raw.quantity===target.quantity);
}
function amount(raw:Record<string,unknown>,target:PostIssueTarget){
 return raw.currency==='RUB'&&int(raw.totalMinor,100,100000000)&&(target.expectedTotalMinor===undefined||raw.totalMinor===target.expectedTotalMinor);
}
function validState(state:unknown,kind:PostIssueKind){
 return state==='SUBMITTED'||state==='AWAITING'||(kind==='SETTLEMENT'?(state==='OBSERVED'||state==='REGISTERED'):state==='VERIFIED');
}
function validHint(state:unknown,raw:Record<string,unknown>){
 return typeof raw.hintReceived==='boolean'&&(state!=='REGISTERED'||raw.hintReceived)&&(state!=='OBSERVED'||!raw.hintReceived);
}
/** Only a complete, explicitly local, current and target-bound capability can authorize a test write. */
export function postIssueCapability(raw:unknown,target:PostIssueTarget):PostIssueCapability|null{
 if(!identity(raw,target)||raw.externalVerified!==false||typeof raw.eligible!=='boolean'||typeof raw.existing!=='boolean'||typeof raw.canReconcile!=='boolean')return null;
 const {state,eligible,existing,canReconcile}=raw;
 const split=target.operationKey!==undefined;
 if(split&&(!canReconcile||typeof raw.hintReceived!=='boolean'))return null;
 let terms:Terms|null=null;
 if(raw.version!==undefined||raw.totalMinor!==undefined||raw.currency!==undefined){
  if(!int(raw.version,1,2147483647)||!amount(raw,target))return null;
  terms={version:raw.version,totalMinor:raw.totalMinor as number,currency:'RUB'};
 }
 if(raw.hintReceived!==undefined&&typeof raw.hintReceived!=='boolean')return null;
 if(state==='READY'){
  if(!terms||!eligible||existing||!split&&canReconcile||raw.hintReceived===true)return null;
 }else if(state==='BLOCKED'){
  if(eligible||existing||!split&&canReconcile||raw.hintReceived===true||split&&!terms)return null;
 }else{
  if(!terms||eligible||!validState(state,target.kind)||state==='AWAITING'||state==='SUBMITTED'&&!existing||state==='REGISTERED'&&!existing||canReconcile&&!existing&&state!=='OBSERVED')return null;
  // Previously observed external evidence can be offered without an owned dispatch hint.
  if(existing&&!validHint(state,raw)||!existing&&raw.hintReceived===true)return null;
 }
 return {state:state as PostIssueCapability['state'],eligible,existing,canReconcile,terms,hintReceived:raw.hintReceived===true};
}
/** Success is never inferred from an HTTP 2xx or a provider dispatch hint. */
export function postIssueReceipt(raw:unknown,target:PostIssueTarget,totalMinor:number,source:'local'|'start'|'reconcile',version?:number):PostIssueReceipt|null{
 if(!identity(raw,target)||!amount(raw,target)||raw.totalMinor!==totalMinor||!validState(raw.state,target.kind)||!validHint(raw.state,raw)||source==='local'&&raw.state==='AWAITING')return null;
 if(target.operationKey!==undefined&&(raw.version!==version||raw.eligible!==false||raw.externalVerified!==false||raw.canReconcile!==true||typeof raw.existing!=='boolean'||(raw.state==='SUBMITTED'||raw.state==='REGISTERED')&&!raw.existing))return null;
 if(raw.state==='VERIFIED'&&source==='reconcile'&&(!int(target.quantity,1,1000000)||raw.quantity!==target.quantity||raw.creditMinor!==totalMinor))return null;
 return {state:raw.state as PostIssueReceipt['state'],totalMinor,hintReceived:raw.hintReceived as boolean,...(target.operationKey===undefined?{}:{existing:raw.existing as boolean})};
}
export function samePostIssueTerms(a:PostIssueCapability,b:PostIssueCapability){
 return a.terms!==null&&b.terms!==null&&a.terms.version===b.terms.version&&a.terms.totalMinor===b.terms.totalMinor;
}
export function matchesLocalPostIssue(capability:PostIssueCapability,receipt:PostIssueReceipt,split=false){
 return (capability.existing||split&&capability.state==='OBSERVED')&&(!split||capability.existing===receipt.existing)&&capability.terms?.totalMinor===receipt.totalMinor&&capability.state===receipt.state&&capability.hintReceived===receipt.hintReceived;
}
export function coherentPostIssue(prior:PostIssueCapability|null,next:PostIssueCapability){
 // A durable slot or verified observation may never regress to a new offer, even in a stale response.
 if(!prior||prior.state==='READY'||prior.state==='BLOCKED')return true;
 if(!samePostIssueTerms(prior,next)||prior.existing&&!next.existing||prior.hintReceived&&!next.hintReceived||next.state==='READY'||next.state==='BLOCKED')return false;
 if(prior.state==='REGISTERED'||prior.state==='VERIFIED')return prior.state===next.state;
 if(prior.state==='OBSERVED')return next.state==='OBSERVED';
 return true;
}

export const splitOperationKey=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
export type SplitSettlementItem={target:PostIssueTarget;capability:PostIssueCapability};
/** The entire order projection must reconcile, before a concrete child operation can be selected. */
export function splitSettlementItems(raw:unknown,orderId:string,grossMinor:number):SplitSettlementItem[]|null{
 if(!object(raw)||raw.test!==true||raw.targetId!==orderId||raw.externalVerified!==false||!int(grossMinor,200,100000000)||!Array.isArray(raw.items)||raw.items.length===1||raw.items.length>49)return null;
 if(!raw.items.length)return []; // Not a split order, or no unambiguous groups. No controls.
 const items:SplitSettlementItem[]=[];const keys=new Set<string>();let sum=0;
 for(const row of raw.items){
  if(!object(row)||!splitOperationKey(row.operationKey)||keys.has(row.operationKey.toLowerCase())||!int(row.totalMinor,100,grossMinor-100)||!int(row.quantity,1,1000000))return null;
  const target:PostIssueTarget={kind:'SETTLEMENT',id:orderId,operationKey:row.operationKey,expectedTotalMinor:row.totalMinor,orderTotalMinor:grossMinor,quantity:row.quantity};
  const capability=postIssueCapability(row,target);
  if(!capability?.terms||items.some(x=>x.capability.terms!.version!==capability.terms!.version))return null;
  keys.add(row.operationKey.toLowerCase());sum+=row.totalMinor;items.push({target,capability});
 }
 // No shortened, partially paginated, duplicated or mispriced list can create an operation.
 if(sum!==grossMinor)return null;
 // A durable unresolved slot makes every other new operation ineligible. A stale/conflicting
 // list that simultaneously offers another write must not present any actionable projection.
 if(items.some(x=>x.capability.state==='SUBMITTED')&&items.some(x=>x.capability.state==='READY'))return null;
 return items;
}
/** An already observed order projection cannot remove or regress a durable issue, including when
 * the operator changes the selected row. List reorder is harmless; changing its identity/amount
 * requires a fresh desk and backend evidence, not silently replacing the selected operation. */
export function coherentSplitSettlement(previous:SplitSettlementItem[]|null,next:SplitSettlementItem[]){
 if(!previous?.length)return true;
 if(previous.length!==next.length)return false;
 return previous.every(old=>{
  const item=next.find(row=>row.target.operationKey===old.target.operationKey);
  return !!item&&item.target.expectedTotalMinor===old.target.expectedTotalMinor&&item.target.quantity===old.target.quantity&&coherentPostIssue(old.capability,item.capability);
 });
}
export function postIssueStorageKey(operatorId:string,target:PostIssueTarget){
 return 'usd-market-post-issue-v1:'+operatorId+':'+target.kind+':'+target.id+(target.operationKey?':'+target.operationKey:'');
}
export function otherSplitUncertain(storage:Pick<Storage,'key'|'length'|'getItem'>,operatorId:string,target:PostIssueTarget){
 if(!target.operationKey)return false;
 const prefix=postIssueStorageKey(operatorId,{kind:'SETTLEMENT',id:target.id})+':',own=postIssueStorageKey(operatorId,target);
 try{for(let i=0;i<storage.length;i++){const key=storage.key(i);if(key?.startsWith(prefix)&&key!==own&&storage.getItem(key)!==null)return true;}return false;}
 catch{return true;}
}
