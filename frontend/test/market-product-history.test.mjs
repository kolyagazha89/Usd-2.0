import test from 'node:test';
import assert from 'node:assert/strict';
import {marketVariantMatrix} from '../src/market/market-model.ts';
import {restoreProductChoice,rememberProductChoice} from '../src/market/market-product-history.ts';

const redL={id:'red-l',size:'L',color:'Красный',priceMinor:210000,points:[{id:'one',available:2}]};
const blackL={...redL,id:'black-l',color:'Чёрный'};
const current=marketVariantMatrix([redL,blackL]);
const selected={productId:'shirt',color:'красный',size:'l',skuId:'red-l'};
const none={color:'',size:''};
const colorOnly={color:'красный',size:''};

test('a choice belongs to the exact product on one history entry, not a catalog default',()=>{
 assert.deepEqual(restoreProductChoice(selected,'shirt',current),{color:'красный',size:'l'});
 assert.deepEqual(restoreProductChoice(undefined,'shirt',current),none);
 assert.deepEqual(restoreProductChoice(selected,'coat',current),none);
 assert.deepEqual(restoreProductChoice(selected,'shirt',null),none);
 assert.deepEqual(restoreProductChoice({productId:'shirt',color:'красный'},'shirt',current),colorOnly);
});

test('removed colors or reassigned SKU cannot select a different item on return',()=>{
 assert.deepEqual(restoreProductChoice(selected,'shirt',marketVariantMatrix([blackL])),none);
 assert.deepEqual(restoreProductChoice(selected,'shirt',marketVariantMatrix([{...redL,id:'replacement'}])),colorOnly);
 assert.deepEqual(restoreProductChoice(selected,'shirt',marketVariantMatrix([{...redL,size:'XL'}])),colorOnly);
 assert.deepEqual(restoreProductChoice({...selected,skuId:undefined},'shirt',current),colorOnly);
 assert.deepEqual(restoreProductChoice({...selected,color:[]},'shirt',current),none);
});

test('even a sold-out selection identifies the original SKU; price and stock are never copied',()=>{
 const updated=marketVariantMatrix([{...redL,priceMinor:245000,points:[{id:'one',available:0}]}]);
 const result=restoreProductChoice({...selected,priceMinor:1,available:99},'shirt',updated);
 assert.deepEqual(result,{color:'красный',size:'l'});
 const live=updated.rows.get(result.color).get(result.size);
 assert.equal(live.priceMinor,245000);assert.equal(live.points[0].available,0);
});

test('replace just the choice on the current entry and preserve route and scroll state',()=>{
 const history={state:{usdScrollY:390,usdRoutePosition:7,other:{value:true}},
  replaceState(...args){assert.equal(args.length,2);this.state=args[0]}};
 rememberProductChoice(selected,history);
 assert.deepEqual(history.state,{usdScrollY:390,usdRoutePosition:7,other:{value:true},usdMarketChoice:selected});
 assert.doesNotThrow(()=>rememberProductChoice(selected,{replaceState(){throw new Error('unavailable')}}));
});
