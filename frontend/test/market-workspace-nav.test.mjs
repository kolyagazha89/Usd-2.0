import test from 'node:test';
import assert from 'node:assert/strict';
import {marketWorkspace,resolveMarketTab,selectMarketArea} from '../src/market/market-workspace-nav.ts';

test('normal Market never links to sandbox-only operations',()=>{
 const groups=marketWorkspace(false,false);
 assert.deepEqual(groups.map(area=>area.id),['catalog','stock','fulfillment']);
 assert.deepEqual(groups.flatMap(area=>area.tabs.map(item=>item.id)),['catalog','labels','stock','points']);
 assert.equal(resolveMarketTab(groups,'custody').tab.id,'catalog');
});
test('sandbox groups provide predictable choices; offline remains separately disabled',()=>{
 const groups=marketWorkspace(true,false);
 assert.equal(resolveMarketTab(groups,'stockReport').area.id,'stock');
 assert.equal(resolveMarketTab(groups,'returns').area.id,'fulfillment');
 assert.equal(resolveMarketTab(groups,'preorder').area.id,'catalog');
 assert.equal(resolveMarketTab(groups,'settlement').area.id,'finance');
 assert.equal(resolveMarketTab(groups,'custody').tab.id,'catalog');
 assert.equal(resolveMarketTab(marketWorkspace(true,true),'custody').area.id,'fulfillment');
});
test('group switches remember their last valid tab but reject another area or a disabled tab',()=>{
 const groups=marketWorkspace(true,false);
 assert.equal(selectMarketArea(groups,'stock',{stock:'counts'}),'counts');
 assert.equal(selectMarketArea(groups,'stock',{stock:'returns'}),'stock');
 assert.equal(selectMarketArea(groups,'fulfillment',{fulfillment:'custody'}),'points');
});
