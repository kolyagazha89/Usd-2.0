import {test} from 'node:test';
import assert from 'node:assert/strict';
import {studioBrowsePath,studioWorkPath,studioWorkRoute} from '../src/studios/studio-model.ts';
import {studioCatalogRoute,studioCatalogRequest} from '../src/studios/studio-catalog-model.ts';
import {studioFeedPath} from '../src/studios/studio-social-model.ts';
import {accountLanding} from '../src/navigation/accountAccess.ts';
const canonical='studio-12345678-9abc-4def-8123-456789abcdef',work='44f33333-aaaa-4bbb-8ccc-ddddeeeeeeee';
const owner={id:'fixture',role:'PARTICIPANT'};
test('canonical existing paths, discussion sign-in scope and aliases remain exactly unchanged',()=>{
 const path='/usd-pro/'+canonical+'/works/'+work;assert.equal(studioWorkPath(canonical,work),path);assert.deepEqual(studioWorkRoute(path),{studioId:canonical,workId:work});assert.equal(accountLanding(owner,path),path);
 assert.equal(studioWorkPath('partner-catalog-id','project-3'),'/usd-pro/partner-catalog-id/works/project-3');
});
test('long and regional historic IDs use only a canonical cold /usd-pro query and exact read-only work',()=>{
 for(const id of ['legacy-студия','legacy-Өфө','x'.repeat(160)]){
  const path=studioWorkPath(id,'project-3');assert.equal(path,'/usd-pro?'+new URLSearchParams({view:'studios',studio:id,work:'project-3'}));
  assert.deepEqual(studioWorkRoute(path),{studioId:id,workId:'project-3',legacyQuery:true});
  assert.equal(studioCatalogRequest(studioCatalogRoute(path)),'/studios/public/'+encodeURIComponent(id)+'/works/project-3');
  assert.equal(accountLanding(owner,path),'/participant','legacy query reads do not broaden post-login redirect scope');
  for(const bad of [path+'&apply=1',path+'&cabinet=1',path+'&studio=another',path+'&next=/admin',path+'#part',path.replace('view=studios&',''),path.replace('work=project-3','work=../admin'),path.replace('studio=','studio=%252F')]){
   assert.equal(studioWorkRoute(bad),null,bad);if(bad.includes('work='))assert.equal(studioCatalogRoute(bad),null,bad);
  }
 }
 for(const id of ['a.b','a/b','a\\b','..','legacy%2fother','legacy studio','x'.repeat(161),'x\n'])assert.equal(studioWorkPath(id,'project-1'),'');
 assert.equal(studioWorkPath('legacy-студия','not-a-work'),'');
 assert.equal(studioWorkRoute('/usd-pro?view=studios&studio='+canonical+'&work='+work),null,'normal UUID cannot create duplicate query route');
});


test('studio sign-in returns to canonical application, feed and card URLs for every account role',()=>{
 const browse=studioBrowsePath('Тюмень','авто звук',3);
 const valid=[studioBrowsePath('','')+'&apply=1',browse+'&apply=1',studioFeedPath({following:true}),
  studioFeedPath({city:'Тюмень',service:'Установка',q:'авто звук',following:true}),studioFeedPath({q:'авто звук'}),
  browse+'&studio=studio-12345678-9abc-4def-8123-456789abcdef',studioBrowsePath('','')+'&studio='+encodeURIComponent('legacy-студия')];
 for(const role of ['PARTICIPANT','ADMIN','JUDGE'])for(const path of valid){
  assert.equal(accountLanding({...owner,role},path),path);
 }
});
test('studio sign-in does not allow extra, duplicate, malformed or noncanonical paths',()=>{
 const app=studioBrowsePath('','')+'&apply=1',feed=studioFeedPath({following:true});
 const invalid=[app+'&apply=1',app+'&next=/admin',app+'&cabinet=1',app+'&scope=following',
  app.replace('view=studios','view=%73tudios'),app.replace('apply=1','%61pply=1'),
  app+'&q=after',app+'#fragment',app.replace('/usd-pro?','https://foreign.example/usd-pro?'),
  app.replace('/usd-pro?','//foreign.example/usd-pro?'),app.replace('/usd-pro','/usd-pro\\\\'),
  '/usd-pro?view=studios&q=%00&apply=1','/usd-pro?view=studios&q=%5C&apply=1',
  '/usd-pro?view=studios&q=%ZZ&apply=1','/usd-pro?view=studios&city=%20a&apply=1',
  '/usd-pro?view=studios&page=00&apply=1','/usd-pro?view=studios&page=9999999999999999&apply=1',
  '/usd-pro?view=studios&q='+('a'.repeat(101))+'&apply=1',feed+'&scope=following',feed+'&x=1',
  feed.replace('scope=following','scope=invalid'),'/usd-pro?view=studios&studio=%252F',
  '/usd-pro?view=studios&studio=abc%2Fdef','/usd-pro?view=studios&studio=abc&work=project-1'];
 for(const [role,fallback] of [['PARTICIPANT','/participant'],['ADMIN','/admin'],['JUDGE','/participant']]){
  for(const path of invalid)assert.equal(accountLanding({...owner,role},path),fallback,path);
 }
});
