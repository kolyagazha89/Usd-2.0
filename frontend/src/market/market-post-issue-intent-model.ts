export type PostIssueKind='SETTLEMENT'|'PARTIAL_REFUND';
export type PostIssueState='READY'|'BLOCKED'|'SUBMITTED'|'AWAITING'|'OBSERVED'|'REGISTERED'|'VERIFIED';
export type PostIssueTarget={kind:PostIssueKind;id:string;expectedTotalMinor?:number;quantity?:number};
type Terms={version:number;totalMinor:number;currency:'RUB'};
export type PostIssueCapability={state:Exclude<PostIssueState,'AWAITING'>;eligible:boolean;existing:boolean;canReconcile:boolean;terms:Terms|null;hintReceived:boolean};
export type PostIssueReceipt={state:Exclude<PostIssueState,'READY'|'BLOCKED'>;totalMinor:number;hintReceived:boolean};
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const int=(value:unknown,min:number,max:number):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=min&&value<=max;
function identity(raw:unknown,target:PostIssueTarget):raw is Record<string,unknown>{
 return object(raw)&&raw.test===true&&raw.kind===target.kind&&raw.targetId===target.id;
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
 let terms:Terms|null=null;
 if(raw.version!==undefined||raw.totalMinor!==undefined||raw.currency!==undefined){
  if(!int(raw.version,1,2147483647)||!amount(raw,target))return null;
  terms={version:raw.version,totalMinor:raw.totalMinor as number,currency:'RUB'};
 }
 if(raw.hintReceived!==undefined&&typeof raw.hintReceived!=='boolean')return null;
 if(state==='READY'){
  if(!terms||!eligible||existing||canReconcile||raw.hintReceived===true)return null;
 }else if(state==='BLOCKED'){
  if(eligible||existing||canReconcile||raw.hintReceived===true)return null;
 }else{
  if(!terms||eligible||!validState(state,target.kind)||state==='AWAITING'||state==='SUBMITTED'&&!existing||state==='REGISTERED'&&!existing||canReconcile&&!existing&&state!=='OBSERVED')return null;
  // Previously observed external evidence can be offered without an owned dispatch hint.
  if(existing&&!validHint(state,raw)||!existing&&raw.hintReceived===true)return null;
 }
 return {state:state as PostIssueCapability['state'],eligible,existing,canReconcile,terms,hintReceived:raw.hintReceived===true};
}
/** Success is never inferred from an HTTP 2xx or a provider dispatch hint. */
export function postIssueReceipt(raw:unknown,target:PostIssueTarget,totalMinor:number,source:'local'|'start'|'reconcile'):PostIssueReceipt|null{
 if(!identity(raw,target)||!amount(raw,target)||raw.totalMinor!==totalMinor||!validState(raw.state,target.kind)||!validHint(raw.state,raw)||source==='local'&&raw.state==='AWAITING')return null;
 if(raw.state==='VERIFIED'&&source==='reconcile'&&(!int(target.quantity,1,1000000)||raw.quantity!==target.quantity||raw.creditMinor!==totalMinor))return null;
 return {state:raw.state as PostIssueReceipt['state'],totalMinor,hintReceived:raw.hintReceived as boolean};
}
export function samePostIssueTerms(a:PostIssueCapability,b:PostIssueCapability){
 return a.terms!==null&&b.terms!==null&&a.terms.version===b.terms.version&&a.terms.totalMinor===b.terms.totalMinor;
}
export function matchesLocalPostIssue(capability:PostIssueCapability,receipt:PostIssueReceipt){
 return capability.existing&&capability.terms?.totalMinor===receipt.totalMinor&&capability.state===receipt.state&&capability.hintReceived===receipt.hintReceived;
}
export function coherentPostIssue(prior:PostIssueCapability|null,next:PostIssueCapability){
 // A durable slot or verified observation may never regress to a new offer, even in a stale response.
 if(!prior||prior.state==='READY'||prior.state==='BLOCKED')return true;
 if(!samePostIssueTerms(prior,next)||prior.existing&&!next.existing||prior.hintReceived&&!next.hintReceived||next.state==='READY'||next.state==='BLOCKED')return false;
 if(prior.state==='REGISTERED'||prior.state==='VERIFIED')return prior.state===next.state;
 if(prior.state==='OBSERVED')return next.state==='OBSERVED';
 return true;
}
