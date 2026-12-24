import {test} from 'node:test';
import assert from 'node:assert/strict';
import {quickSizeRunDraft,quickVariantDraft,quickVariantConfirmation} from '../src/market/market-quick-variants.ts';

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

test('one explicit color and its sizes survive preview, not just a CSV caption',()=>{
 const fields={prefix:' black ',choices:'m, L',caption:' Чёрный  мат ',price:'1890,50'};
 const {rows,run}=quickSizeRunDraft(fields);
 assert.deepEqual(run,{prefix:'BLACK',color:'Чёрный мат',sizes:['M','L'],priceMinor:189050});
 assert.deepEqual(rows[1],{code:'BLACK-L',variant:'Чёрный мат · L',color:'Чёрный мат',size:'L',priceMinor:189050});
 const preview=rows.map(row=>({row,action:'create'}));
 assert.equal(quickVariantConfirmation(preview,rows),true);
 assert.equal(quickVariantConfirmation(preview.map(({row:{color,...row},action})=>({row,action})),rows),false);
 assert.equal(quickVariantConfirmation(preview.map(item=>({...item,row:{...item.row,size:'XL'}})),rows),false);
 assert.deepEqual(quickSizeRunDraft({...fields,choices:'S'}).run.sizes,['S']);
 for(const patch of [{caption:''},{caption:'x'.repeat(55)},{choices:'L,L'},{choices:'--'},{choices:''},{choices:'L/M'}]){
  assert.throws(()=>quickSizeRunDraft({...fields,...patch}));
 }
});

test('automatic size runs preview server codes; manual and CSV rows still require the exact requested codes',()=>{
 const draft=quickSizeRunDraft({prefix:'',choices:'M L',caption:'Чёрный',price:'900'});
 assert.equal(draft.run.prefix,undefined);
 const preview=draft.rows.map((row,i)=>({row:{...row,code:i?'USD-12345678-001':'SUPPLIER-M'},action:i?'create':'same'}));
 assert.equal(quickVariantConfirmation(preview,draft.rows),true);
 assert.equal(quickVariantConfirmation(preview.map(i=>({...i,row:{...i.row,code:'DUP'}})),draft.rows),false);
 assert.equal(quickVariantConfirmation(preview.map(i=>({...i,row:{...i.row,code:''}})),draft.rows),false);
 assert.equal(quickVariantConfirmation(preview.map(i=>({...i,row:{...i.row,priceMinor:1}})),draft.rows),false);
 assert.throws(()=>quickVariantDraft({prefix:'',choices:'M L',caption:'Набор',price:'900'}));
});
