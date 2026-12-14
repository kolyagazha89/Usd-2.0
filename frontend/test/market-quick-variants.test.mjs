import {test} from 'node:test';
import assert from 'node:assert/strict';
import {quickVariantDraft,quickVariantConfirmation} from '../src/market/market-quick-variants.ts';

test('one price and prefix give three distinct append-only variant rows, preserving the public color',()=>{
 const draft=quickVariantDraft({prefix:' usd-shirt ',choices:'S, M, L',caption:'Чёрный "USD";',price:'1'.repeat(4)+',50'});
 assert.deepEqual(draft.rows.map(x=>[x.code,x.variant,x.priceMinor]),[
  ['USD-SHIRT-S','Чёрный "USD"; · S',111150],['USD-SHIRT-M','Чёрный "USD"; · M',111150],['USD-SHIRT-L','Чёрный "USD"; · L',111150],
 ]);
 assert.match(draft.csv,/USD-SHIRT-M;"Чёрный ""USD""; · M";;111150;1/);
});
test('rejects duplicate or invalid sizes and invalid money before any request',()=>{
 const good={prefix:'USD',choices:'S,M',caption:'',price:'1500'};
 for(const patch of [{choices:'M,m'},{choices:'XXL/2, M'},{choices:'S'},{prefix:'Товар'},{price:'-5'},{price:'1.001'},{caption:'text\nline'}]){
  assert.throws(()=>quickVariantDraft({...good,...patch}));
 }
});
test('append-only UI cannot confirm updates or conflicts; identical saved rows make retry safe',()=>{
 const draft=quickVariantDraft({prefix:'USD',choices:'S,M,L',caption:'',price:'1500'});
 const items=draft.rows.map(row=>({row,action:'create'}));
 assert.equal(quickVariantConfirmation(items,draft.rows),true);
 assert.equal(quickVariantConfirmation([{...items[0],action:'same'},...items.slice(1)],draft.rows),true);
 assert.equal(quickVariantConfirmation([{...items[0],action:'update'},...items.slice(1)],draft.rows),false);
 assert.equal(quickVariantConfirmation([{...items[0],action:'conflict'},...items.slice(1)],draft.rows),false);
 assert.equal(quickVariantConfirmation(items.slice(1),draft.rows),false);
 assert.equal(quickVariantConfirmation(items.map(x=>({...x,action:'same'})),draft.rows),false);
});

test('ambiguous issuance errors require readback but invalid input and missing access do not',async()=>{
 const {marketIssueNeedsReadback}=await import('../src/market/market-issue-recovery.ts');
 for(const error of [new TypeError('network'),{name:'AbortError'},{status:408},{status:409},{status:500},{status:503}])assert.equal(marketIssueNeedsReadback(error),true);
 for(const status of [400,401,403,404,429])assert.equal(marketIssueNeedsReadback({status}),false);
});
