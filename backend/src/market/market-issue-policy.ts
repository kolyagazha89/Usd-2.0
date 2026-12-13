import {randomInt,scryptSync,timingSafeEqual} from 'node:crypto';

export const issueCodeDurationMs=15*60*1000;
export const issueMaxAttempts=5;
export const issuePinPattern=/^\d{10}$/;
export function generateIssuePin(){return String(randomInt(10_000_000_000)).padStart(10,'0')}
export function issuePinDigest(orderId:string,salt:string,pin:string){
 return scryptSync(pin,salt+':'+orderId,32).toString('hex');
}
export function issuePinMatches(digest:string,orderId:string,salt:string,pin:string){
 if(!issuePinPattern.test(pin)||!/^[0-9a-f]{64}$/.test(digest))return false;
 return timingSafeEqual(Buffer.from(digest,'hex'),Buffer.from(issuePinDigest(orderId,salt,pin),'hex'));
}
type Candidate={state:string;warehouseId:string;checkout:{warehouseId:string;eventId:string|null;method:string}|null};
export function issueEligibility(order:Candidate,stageId:string|null){
 const plan=order.checkout;
 return order.state==='TEST_PAID'&&plan?.warehouseId===order.warehouseId&&
  (plan.method==='PICKUP'&&plan.eventId===null||plan.method==='EVENT'&&!!stageId&&plan.eventId===stageId);
}
