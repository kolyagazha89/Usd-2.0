import assert from 'node:assert/strict';
import test from 'node:test';
import {installPlatform,installRoute,shouldShowInstallHint,shouldOfferManualInstall,manualInstallRoute,mediaMatches,standaloneMode,closedInstallHint,readInstallHint,writeInstallHint,INSTALL_HINT_KEY,DISMISS_DAYS} from '../src/pwa/install-hint-model.ts';
const base={platform:'ios',mobile:true,standalone:false,secure:true,online:true,lan:false,route:true,suppressed:false};
test('mobile only; never installed, insecure, offline, venue, editing or dismissed',()=>{
 assert.equal(shouldShowInstallHint(base),true);for(const [k,v] of Object.entries({platform:null,mobile:false,standalone:true,secure:false,online:false,lan:true,route:false,suppressed:true}))assert.equal(shouldShowInstallHint({...base,[k]:v}),false,k);
 assert.equal(installPlatform('Mozilla iPhone','iPhone',5),'ios');assert.equal(installPlatform('Mozilla Macintosh','MacIntel',5),'ios');assert.equal(installPlatform('Android Mobile','Linux',5),'android');assert.equal(installPlatform('Android','Linux',5),null);assert.equal(installPlatform('Desktop','MacIntel',0),null);
 assert.equal(standaloneMode({matchMedia:q=>({matches:q.includes('standalone')}),navigator:{}}),true);assert.equal(standaloneMode({matchMedia:()=>({matches:false}),navigator:{standalone:true}}),true);
});
test('public browsing and account overview only; avoid registration/edit/auth/admin/checkout/offline',()=>{
 for(const path of ['/','/stages','/stages/test','/news/foo','/usd-pro?studio=abc','/wiki'])assert.equal(installRoute(path,false),true,path);
 assert.equal(installRoute('/participant?tab=overview',true),true);assert.equal(installRoute('/participant',false),false);
 for(const path of ['/login','/admin','/participant?tab=profile','/participant?tab=cars','/participant/studio/write','/usd-pro?cabinet=1','/news?feed=wiki&view=write','/news?feed=forum&view=forum&new=1','/stages/id/register','/market/cart','/offline-event','/venue/live','/reset-password'])assert.equal(installRoute(path,true),false,path);
});
test('local dismissal is bounded and installed marker is quiet; disabled storage is harmless',()=>{
 let raw=null;const storage={getItem:k=>{assert.equal(k,INSTALL_HINT_KEY);return raw;},setItem:(k,v)=>{assert.equal(k,INSTALL_HINT_KEY);raw=v;}};const now=1700000000000;
 let record=closedInstallHint(now);writeInstallHint(storage,record);assert.equal(record.until,now+DISMISS_DAYS*86400000);assert.deepEqual(readInstallHint(storage,now+1000),record);assert.equal(readInstallHint(storage,record.until),null);
 writeInstallHint(storage,closedInstallHint(now,true));assert.equal(readInstallHint(storage,now+5000000000).installed,true);assert.equal(readInstallHint({getItem(){throw Error()}},now),null);writeInstallHint({setItem(){throw Error()}},record);
 raw='{"until":999999999999999}';assert.equal(readInstallHint(storage,now),null);
});

test('missing matchMedia fails closed without blocking the application',()=>{
 assert.equal(mediaMatches({},'(max-width: 600px)'),false);assert.equal(mediaMatches({matchMedia:undefined},'(max-width: 600px)'),false);
 assert.equal(standaloneMode({navigator:{}}),false);assert.equal(standaloneMode({navigator:{standalone:true}}),true);
 assert.equal(shouldShowInstallHint({...base,mobile:mediaMatches({},'(max-width: 600px)')}),false);
});

test('manual menu ignores cooldown, but not installed, platform, security, venue or route boundaries',()=>{
 const manual={...base,installed:false};assert.equal(shouldOfferManualInstall(manual),true);assert.equal(shouldOfferManualInstall({...manual,suppressed:true}),true);
 for(const [k,v] of Object.entries({platform:null,mobile:false,standalone:true,installed:true,secure:false,online:false,lan:true,route:false}))assert.equal(shouldOfferManualInstall({...manual,[k]:v}),false,k);
 for(const path of ['/','/news/foo','/rules','/documents','/privacy','/tools','/equipment'])assert.equal(manualInstallRoute(path),true,path);
 for(const path of ['/admin','/participant','/login','/market/cart','/offline-event','/venue/live','/wiki?view=write','/tools?edit=1','/usd-pro?cabinet=1'])assert.equal(manualInstallRoute(path),false,path);
 assert.equal(installRoute('/rules',false),false,'manual action must not expand the automatic hint routes');
});

test('country foundation retains legacy RU install routes and suppresses unsupported or ambiguous scope',()=>{
 for(const path of ['/stages','/stages?scope=RU','/results?scope=%52%55','/stages?scope=RU#protocol']){assert.equal(installRoute(path,false),true,path);assert.equal(manualInstallRoute(path),true,path)}
 for(const scope of ['KZ','INT','BY','ru','','RU&scope=RU','RU&scope=KZ'])for(const path of ['/stages','/rules','/participant?tab=overview']){const query=path+(path.includes('?')?'&':'?')+'scope='+scope;assert.equal(installRoute(query,true),false,query);assert.equal(manualInstallRoute(query),false,query)}
 assert.equal(manualInstallRoute('/rules?scope=RU'),true);assert.equal(installRoute('/rules?scope=RU',false),false);
});

test('malformed scope aliases cannot open either installation hint',()=>{
 for(const alias of ['Scope=KZ','scope%5B%5D=KZ','scope.code=KZ','scope=RU&scope%5B%5D=KZ']){
  assert.equal(installRoute('/stages?'+alias,false),false,alias);
  assert.equal(manualInstallRoute('/rules?'+alias),false,alias);
 }
});
