import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

assert.equal(process.env.USD_SYNTHETIC_CANDIDATE,'true','only the isolated candidate lab is supported');
const sha=process.env.USD_EXPECTED_CANDIDATE;
assert.match(sha??'',/^[a-f0-9]{40}$/);
const base='http://stage-api:3000',origin='https://usd-staging.invalid';
async function request(method,path,status,token,body){
 const response=await fetch(base+path,{method,headers:{Origin:origin,
  ...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},
  body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(10000),redirect:'error'});
 assert.equal(response.status,status,method+' '+path+' returned an unexpected status');
 const text=await response.text();
 return text?JSON.parse(text):null;
}
async function auth(email,password){
 assert.match(password??'',/^[a-f0-9]{48}$/,'missing generated smoke credential');
 const {accessToken}=await request('POST','/auth/login',201,null,{email,password});
 assert.ok(accessToken);
 return accessToken;
}
assert.equal((await request('GET','/release',200)).revision,sha);
const admin=await auth('candidate-admin@example.invalid',process.env.USD_CANDIDATE_ADMIN_PASSWORD);
const buyer=await auth('rehearsal@example.invalid',process.env.USD_CANDIDATE_GARAGE_PASSWORD);
const secondBuyer=await auth('candidate-judge@example.invalid',process.env.USD_CANDIDATE_JUDGE_PASSWORD);
const adminMarket='/market/admin',priceMinor=180000;
const product=await request('POST',adminMarket+'/products',201,admin,{title:'Synthetic operator shirt',description:'Rehearsal only',category:'CLOTHING',isActive:false});
const scoped=(await request('GET',adminMarket+'?product='+product.id,200,admin)).products;
assert.deepEqual(scoped.map(row=>row.id),[product.id]);
assert.deepEqual(scoped[0].variants,[]);
await request('GET','/market/catalog/'+product.id,404);
const csvBase=adminMarket+'/sandbox/products/'+product.id+'/variants.csv';
const sizes=['S','M','L'];
const csv=['SKU;Вариант;Штрихкод;Цена_коп;Активен',...sizes.map(size=>'OPERATOR-SHIRT-'+size+';"Чёрный · '+size+'";;'+priceMinor+';1')].join('\r\n')+'\r\n';
const preview=await request('POST',csvBase+'/preview',201,admin,{csv});
assert.equal(preview.summary.create,3);
await request('POST',csvBase+'/import',403,buyer,{csv,revision:preview.revision,appendOnly:true});
assert.equal((await request('POST',csvBase+'/import',201,admin,{csv,revision:preview.revision,appendOnly:true})).summary.create,3);
await request('POST',csvBase+'/import',409,admin,{csv,revision:preview.revision,appendOnly:true});
const editedCsv=csv.replace(String(priceMinor),String(priceMinor+1));
const conflicting=await request('POST',csvBase+'/preview',201,admin,{csv:editedCsv});
assert.equal(conflicting.summary.update,1);
await request('POST',csvBase+'/import',409,admin,{csv:editedCsv,revision:conflicting.revision,appendOnly:true});
const variants=(await request('GET',adminMarket+'?product='+product.id,200,admin)).products[0].variants;
assert.equal(variants.length,3);
assert.ok(variants.every(row=>row.priceMinor===priceMinor&&row.inventory.length===0));
const point=await request('POST',adminMarket+'/points',201,admin,{name:'Synthetic operator point',pickupNote:'Test only',isActive:true});
const supplier=await request('POST',adminMarket+'/sandbox/suppliers',201,admin,{name:'Synthetic operator supplier',isActive:true});
const receiving=adminMarket+'/sandbox/receiving';
let received=0;
// The API validates the calendar date against UTC midnight, not Moscow time.
const now=Date.now();
const receivedOn=new Date(now).toISOString().slice(0,10);
const futureDate=new Date(now+2*86400000).toISOString().slice(0,10);
for(const [index,variant] of variants.entries()){
 const lot={skuId:variant.id,warehouseId:point.id,supplierId:supplier.id,batchCode:'OPERATOR-SHIRT-LOT',
  receivedOn,quantity:2,unitCostMinor:60000,requestKey:randomUUID()};
 if(index===0)await request('POST',receiving,400,admin,{...lot,receivedOn:futureDate});
 const first=await request('POST',receiving,201,admin,lot);
 assert.equal((await request('POST',receiving,201,admin,lot)).id,first.id);
 received+=first.quantity;
}
assert.equal(received,6);
assert.deepEqual((await request('GET',adminMarket+'?product='+product.id,200,admin)).products[0].variants.map(row=>row.inventory[0].onHand),[2,2,2]);
await request('PATCH',adminMarket+'/products/'+product.id,200,admin,{title:'Synthetic operator shirt',description:'Rehearsal only',category:'CLOTHING',isActive:true});
const productPath='/market/catalog/'+product.id;
const publicItem=await request('GET',productPath,200);
assert.ok(!JSON.stringify(publicItem).includes('unitCostMinor'));
const chosen=publicItem.variants.find(row=>row.code==='OPERATOR-SHIRT-M');
assert.ok(chosen);
const purchase=await request('POST','/market/orders',201,buyer,{warehouseId:point.id,quotedTotalMinor:priceMinor,items:[{skuId:chosen.id,quantity:1}],requestKey:randomUUID()});
const checkout='/market/sandbox/orders/'+purchase.id;
const quote=await request('POST',checkout+'/plan',201,buyer,{method:'EVENT',expectedTotalMinor:priceMinor});
const pay={status:'APPROVE',confirmed:true,totalMinor:quote.totalMinor,currency:'RUB',version:quote.version,requestKey:randomUUID()};
const confirmation=await request('POST',checkout+'/simulate',201,buyer,pay);
assert.equal((await request('POST',checkout+'/simulate',201,buyer,pay)).id,confirmation.id);
const desk='/market/sandbox/desk/'+purchase.id;
await request('POST',adminMarket+'/sandbox/issue-grants',201,admin,{email:'candidate-judge@example.invalid',warehouseId:point.id,method:'EVENT'});
const code=await request('POST',checkout+'/issue-code',201,buyer,{});
const beforeIssue=await request('GET',desk,200,secondBuyer);
assert.equal(beforeIssue.items[0].quantity,1);
assert.ok(!('totalMinor' in beforeIssue)&&!('pin' in beforeIssue));
const issue={pin:code.pin,confirmed:true};
await request('POST',desk,201,secondBuyer,issue);
await request('POST',desk,409,secondBuyer,issue);
const history=await request('GET','/market/orders/me/'+purchase.id,200,buyer);
assert.ok(history.issuedAt);
const stock=(await request('GET',adminMarket+'?product='+product.id,200,admin)).products[0].variants;
assert.equal(stock.find(row=>row.id===chosen.id).inventory[0].onHand,1);
assert.equal(stock.find(row=>row.id===chosen.id).inventory[0].reserved,0);
assert.deepEqual(stock.filter(row=>row.id!==chosen.id).map(row=>row.inventory[0].onHand),[2,2]);
console.log('Market operator journey: hidden product, three sizes in one non-overwriting batch, three receipts with retry, published purchase by size, event handoff and exactly one deduction.');

// Follow the same event-issued SKU across the buyer's return, warehouse,
// financial journal, and a second shopper. Nobody can sell quarantine.
const inventoryId=stock.find(row=>row.id===chosen.id).inventory[0].id;
const returnsPath=checkout+'/returns';
const line=(await request('GET',returnsPath,200,buyer)).lines[0];
assert.equal(line.issuedQuantity,1);
const newPrice=priceMinor+15000;
await request('PATCH',adminMarket+'/variants/'+chosen.id,200,admin,{
 code:chosen.code,variant:chosen.variant,priceMinor:newPrice,isActive:true,
});
const claimInput={lineId:line.id,quantity:1,reason:'Synthetic wrong size',requestKey:randomUUID()};
const claim=await request('POST',returnsPath,201,buyer,claimInput);
assert.equal((await request('POST',returnsPath,201,buyer,claimInput)).id,claim.id);
assert.equal(claim.creditMinor,priceMinor,'refund the purchase, not the new retail price');
const returnDesk=adminMarket+'/sandbox/returns/'+claim.id;
const quarantine=await request('PATCH',returnDesk,200,admin,{action:'RECEIVE',revision:claim.revision});
assert.equal(quarantine.state,'QUARANTINED');
const stockOfSize=async()=>((await request('GET',productPath,200)).variants.find(row=>row.id===chosen.id)).points.find(row=>row.id===point.id).available;
assert.equal(await stockOfSize(),1);
const basket={warehouseId:point.id,quotedTotalMinor:newPrice*2,items:[{skuId:chosen.id,quantity:2}],requestKey:randomUUID()};
await request('POST','/market/orders',409,secondBuyer,basket);
const finances=async()=>(await request('GET',adminMarket+'/sandbox/settlement',200,admin)).totals;
const beforeCredit=await finances();
const disposition={action:'RESTOCK',revision:quarantine.revision};
const credited=await request('PATCH',returnDesk,200,admin,disposition);
assert.equal(credited.state,'TEST_REFUNDED');
await request('PATCH',returnDesk,409,admin,disposition);
const afterCredit=await finances();
assert.equal(afterCredit.refunds,beforeCredit.refunds+1);
assert.equal(afterCredit.refundMinor-beforeCredit.refundMinor,priceMinor);
assert.equal(afterCredit.grossMinor,beforeCredit.grossMinor);
assert.equal(await stockOfSize(),2);
const secondOrder=await request('POST','/market/orders',201,secondBuyer,basket);
assert.equal((await request('POST','/market/orders',201,secondBuyer,basket)).id,secondOrder.id);
assert.equal(await stockOfSize(),0);
const cancel='/market/orders/me/'+secondOrder.id+'/cancel';
assert.equal((await request('PATCH',cancel,200,secondBuyer,{})).state,'CANCELLED');
assert.equal((await request('PATCH',cancel,200,secondBuyer,{})).state,'CANCELLED');
assert.equal(await stockOfSize(),2);
const movements=(await request('GET',adminMarket+'/inventory/'+inventoryId,200,admin)).items;
const deltas=id=>movements.filter(row=>row.orderId===id)
 .map(({kind,onHandDelta,reservedDelta,quarantineDelta})=>[kind,onHandDelta,reservedDelta,quarantineDelta])
 .sort(([a],[b])=>a.localeCompare(b));
assert.deepEqual(deltas(purchase.id),[
 ['ISSUE',-1,-1,0],['QUARANTINE',0,0,1],['RESERVE',0,1,0],['RETURN_RESTOCK',1,0,-1],
]);
assert.deepEqual(deltas(secondOrder.id),[['RELEASE',0,-2,0],['RESERVE',0,2,0]]);
const finalStock=(await request('GET',adminMarket+'?product='+product.id,200,admin)).products[0].variants;
assert.ok(finalStock.every(row=>row.inventory[0].onHand===2&&row.inventory[0].reserved===0));
console.log('Market event return to resale: quarantine excluded, frozen price credited exactly once, same SKU reserved at its new price, cancellation restores the exact lot-independent balance.');
