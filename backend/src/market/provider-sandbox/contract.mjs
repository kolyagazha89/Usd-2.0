// YooKassa v3 wire contract for the offline acceptance runner. No network, URLs from callers or secrets.
const ref={test:value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(value)};
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const valid=(ok,code)=>{if(!ok)throw Error(code)};
const whole=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
export function money(n){valid(whole(n,1,100_100_000),'amount');return {value:Math.floor(n/100)+'.'+String(n%100).padStart(2,'0'),currency:'RUB'};}
export function snapshot(order,plan){
 valid(order?.state==='HELD'&&ref.test(order.id??'')&&order.currency==='RUB','held order');
 valid(ref.test(order.warehouseId??'')&&order.warehouseId===plan.warehouseId&&plan.orderId===order.id,'quote owner');
 valid(whole(plan.version,1,2**31-1)&&whole(order.expiresAt,1,Number.MAX_SAFE_INTEGER),'quote version');
 valid(Array.isArray(order.lines)&&order.lines.length>0&&order.lines.length<=100,'order lines');
 const ids=new Set();
 const lines=order.lines.map(row=>{
  valid(typeof row.skuId==='string'&&ref.test(row.skuId)&&!ids.has(row.skuId),'sku');
  ids.add(row.skuId);
  valid(whole(row.unitMinor,1,100_000_000)&&whole(row.qty,1,999),'line amount');
  return {skuId:row.skuId,qty:row.qty,unitMinor:row.unitMinor};
 }).sort((a,b)=>a.skuId<b.skuId?-1:a.skuId>b.skuId?1:0);
 const goods=lines.reduce((n,r)=>n+r.qty*r.unitMinor,0);
 valid(whole(goods,1,100_000_000)&&goods===order.totalMinor&&goods===plan.goodsMinor,'unverified goods');
 const {method,locationLabel}=plan;
 valid(typeof locationLabel==='string'&&locationLabel.trim().length>0&&locationLabel.length<=160,'location');
 valid((method==='PICKUP'&&!plan.eventId&&!plan.destination&&plan.feeMinor===0)||
  (method==='EVENT'&&typeof plan.eventId==='string'&&ref.test(plan.eventId)&&!plan.destination&&plan.feeMinor===0)||
  (method==='COURIER'&&!plan.eventId&&typeof plan.destination==='string'&&ref.test(plan.destination)&&whole(plan.feeMinor,0,100_000)),'receiving');
 valid(plan.currency==='RUB'&&plan.totalMinor===goods+plan.feeMinor,'unverified quote');
 return {orderId:order.id,warehouseId:order.warehouseId,version:plan.version,expiresAt:order.expiresAt,lines,method,locationLabel,
  destination:plan.destination??null,eventId:plan.eventId??null,goodsMinor:goods,feeMinor:plan.feeMinor,totalMinor:plan.totalMinor,currency:'RUB'};
}
export function providerId(val){valid(typeof val==='string'&&ref.test(val),'provider object id');return val;}
export function requestFor(op,quote,paymentId){
 valid(uuid.test(op.key),'operation key');
 const amount=money(quote.totalMinor),isPayment=op.kind==='payment';
 valid(isPayment||op.kind==='refund','operation kind');
 const body=isPayment?{amount,capture:true,confirmation:{type:'redirect',return_url:'https://market.invalid/orders/'+quote.orderId},
  metadata:{market_order_id:quote.orderId,market_attempt_id:op.key}}:
  {amount,payment_id:providerId(paymentId),description:'USD test refund '+op.key};
 return {method:'POST',path:isPayment?'/v3/payments':'/v3/refunds',headers:{'Idempotence-Key':op.key},body};
}
export function verifyRead(op,quote,shopId,o,paymentId){
 valid(o&&o.id===providerId(op.provider_id),'provider object mismatch');
 const amount=money(quote.totalMinor);
 valid(o.amount?.currency===amount.currency&&o.amount.value===amount.value,'provider amount mismatch');
 valid(['pending','succeeded','canceled'].includes(o.status),'unknown provider state');
 if(op.kind==='payment'){
  valid(o.test===true&&o.recipient?.account_id===shopId&&o.metadata?.market_order_id===quote.orderId
    &&o.metadata?.market_attempt_id===op.key&&o.paid===(o.status==='succeeded'),'unverified test payment');
 }else{
  // Refund has no test boolean or arbitrary metadata: bind it to a GET-verified test payment AND our saved operation marker.
  valid(op.kind==='refund'&&o.payment_id===providerId(paymentId)&&o.description==='USD test refund '+op.key,'unverified refund');
 }
 return o.status==='succeeded'?'SUCCEEDED':o.status==='canceled'?'CANCELED':'PENDING';
}
