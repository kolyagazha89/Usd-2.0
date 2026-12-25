import {test} from 'node:test';
import assert from 'node:assert/strict';
import {studioWorkPath,studioWorkRoute} from '../src/studios/studio-model.ts';
import {studioCatalogRoute,studioCatalogRequest} from '../src/studios/studio-catalog-model.ts';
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
