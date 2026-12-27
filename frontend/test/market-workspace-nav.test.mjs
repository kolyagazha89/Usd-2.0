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
test('working stock shows documents and labels but no sandbox orders, financial operations or legacy pickup',()=>{
 const groups=marketWorkspace(false,false,true),views=groups.flatMap(g=>g.tabs.map(v=>v.id));
 assert.deepEqual(groups.map(g=>g.id),['catalog','stock']);assert.equal(resolveMarketTab(groups,'points').area.id,'stock');
 for(const n of ['catalog','stock','points','labels','receiving','counts','transfers','stockReport','stockJournal','shippingProfiles','writeoffs'])assert.ok(views.includes(n),n);
 for(const n of ['orders','preorder','returns','deskAccess','shipments','custody','settlement','issue'])assert.ok(!views.includes(n),n);
 assert.equal(resolveMarketTab(groups,'orders').tab.id,'catalog');
});

test('measured package setup belongs only to private real-stock workspace',()=>{assert.equal(resolveMarketTab(marketWorkspace(false,false,true),'shippingProfiles').area.id,'stock');for(const mode of [marketWorkspace(false,false),marketWorkspace(true,false)])assert.equal(resolveMarketTab(mode,'shippingProfiles').tab.id,'catalog');});

test('provider configuration is a read-only sandbox finance destination, never a real-stock tab',()=>{
 assert.equal(resolveMarketTab(marketWorkspace(true,false,false,true),'providerSetup').area.id,'finance');
 assert.equal(resolveMarketTab(marketWorkspace(true,false),'providerSetup').tab.id,'catalog');
 for(const real of [true,false])assert.equal(resolveMarketTab(marketWorkspace(false,false,real),'providerSetup').tab.id,'catalog');
});

test('real writeoff document stays in the real warehouse only',()=>{
 assert.equal(resolveMarketTab(marketWorkspace(false,false,true),'writeoffs').area.id,'stock');
 for(const mode of [marketWorkspace(false,false),marketWorkspace(true,false)])assert.equal(resolveMarketTab(mode,'writeoffs').tab.id,'catalog');
});

test('only the authorized commercial workspace reveals real orders without mixing test actions',()=>{
 const groups=marketWorkspace(false,false,true,false,true);
 assert.equal(resolveMarketTab(groups,'orders').area.id,'fulfillment');
 assert.deepEqual(groups.find(group=>group.id==='fulfillment').tabs.map(tab=>tab.id),['orders']);
 assert.equal(resolveMarketTab(marketWorkspace(false,false,false,false,true),'orders').tab.id,'catalog');
 assert.ok(marketWorkspace(true,false,false,false,true).find(group=>group.id==='fulfillment').tabs.some(tab=>tab.id==='issue'));
});
