import assert from 'node:assert/strict';

// Synthetic independent context of the exact built homepage. No production
// network, real user records or cross-scenario fixture state.
export async function verifyHomeLiveAuthority(browser,base){
 const context=await browser.newContext({viewport:{width:390,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
 const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
 const now=new Date(Date.now()+2*3600000).toISOString();
 const stage=id=>({id,name:'Этап '+id,status:'PUBLISHED',date:now.slice(0,10),startTimeMsk:now.slice(11,16),season:{year:2026},resultsPublishedAt:now});
 let stages=[stage('A'),stage('B')],selected='A',enabled=true,metadataFailure='',metadataHold=null;
 const holds=new Map(),names={A:'Старый',B:'Другой'},calls=[],pending=[];
 const makeHold=()=>{const held=deferred();pending.push(held);return held};
 try{
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url()),p=url.pathname.replace(/^\/api\//,'/');
   const api=url.hostname==='api.usd-russia.ru'||url.pathname.startsWith('/api/');
   if(!api)return url.origin===new URL(base).origin?route.continue():route.abort();
   const headers={'access-control-allow-origin':new URL(base).origin,'access-control-allow-credentials':'true'};
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':request.headers()['access-control-request-headers']??'content-type,authorization'}});
   calls.push(p);let body=[],status=200;
   if(p==='/auth/refresh')status=401;
   else if(p==='/site-settings/public'||p==='/stages/public'){
    const held=metadataHold?.path===p?metadataHold.request:null;if(held)await held.promise;
    if(metadataFailure===p)status=503;
    else body=p==='/stages/public'?stages:{settings:{liveResults:{enabled,stageId:selected,refreshSeconds:60},homepage:{showLiveResults:true,showLatestResults:false}}};
   }else if(p.startsWith('/stages/public/'))body=stages.find(x=>x.id===p.split('/').at(-1));
   else if(p.startsWith('/results/stage/')){
    const id=p.split('/').at(-1),name=names[id],hold=holds.get(id);if(hold)await hold.promise;
    body=[{id:'result-'+id,value:150,place:1,unit:'DB',registrationClass:{class:{id:'class',name:'Limited',direction:{name:'SPL'},unit:'DB'}},registration:{participant:{id:'person-'+id,firstName:'Спортсмен',lastName:name,isPublic:true},stage:stages.find(x=>x.id===id)}}];
   }
   return route.fulfill({status,headers,json:body}).catch(()=>{});
  });
  const page=await context.newPage();await page.goto(base);
  const section=page.locator('[data-home-block="live-results"]');
  const person=name=>section.getByText(name+' Спортсмен',{exact:true});
  const focus=async()=>{await page.waitForTimeout(300);await page.evaluate(()=>window.dispatchEvent(new Event('focus')))};
  const count=path=>calls.filter(p=>p===path).length;
  const waitCall=async(path,expected)=>{for(let i=0;i<60&&count(path)<expected;i++)await page.waitForTimeout(100);assert.ok(count(path)>=expected,'expected request '+path)};
  await person('Старый').waitFor();
  const holdB=makeHold();holds.set('B',holdB);selected='B';await focus();await section.getByText('Этап B',{exact:true}).waitFor();assert.equal(await person('Старый').count(),0);await waitCall('/results/stage/B',1);
  const holdA=makeHold(),aBefore=count('/results/stage/A');holds.set('A',holdA);names.A='Новый';selected='A';await focus();await section.getByText('Этап A',{exact:true}).waitFor();await waitCall('/results/stage/A',aBefore+1);
  assert.equal(await person('Старый').count(),0,'old A must not return before new A results');holdB.resolve();await page.waitForTimeout(300);assert.equal(await person('Другой').count(),0,'late B must not repopulate A');holdA.resolve();await person('Новый').waitFor();holds.clear();
  enabled=false;await focus();await page.locator('[data-live-state="waiting"]').waitFor();const reenabled=makeHold(),disabledBefore=count('/results/stage/A');holds.set('A',reenabled);names.A='Повторный';enabled=true;await focus();await page.locator('[data-live-state="live"]').waitFor();await waitCall('/results/stage/A',disabledBefore+1);assert.equal(await person('Новый').count(),0,'re-enabled feed must await fresh results');reenabled.resolve();await person('Повторный').waitFor();holds.clear();
  stages=stages.map(row=>row.id==='A'?{...row,resultsPublishedAt:null}:row);await focus();await section.getByText('ОЖИДАНИЕ ЗАМЕРОВ',{exact:true}).first().waitFor();assert.equal(await person('Повторный').count(),0,'withdrawn publication must remove displayed rows');
  const republished=makeHold(),unpublishedBefore=count('/results/stage/A');holds.set('A',republished);names.A='Опубликованный';stages=stages.map(row=>row.id==='A'?stage('A'):row);await focus();await waitCall('/results/stage/A',unpublishedBefore+1);assert.equal(await person('Повторный').count(),0,'republished feed must await fresh results');republished.resolve();await person('Опубликованный').waitFor();holds.clear();
  for(const path of ['/site-settings/public','/stages/public']){
   metadataFailure=path;await focus();await page.locator('[data-live-state="waiting"]').waitFor();
   const before=count(path),held=makeHold();metadataFailure='';metadataHold={path,request:held};await focus();await waitCall(path,before+1);await page.waitForTimeout(150);
   assert.equal(await section.getAttribute('data-live-state'),'waiting','failed metadata cannot become LIVE before delayed recovery resolves: '+path);held.resolve();await page.locator('[data-live-state="live"]').waitFor();metadataHold=null;
  }
  console.log('PASS actual LIVE selection A→B→A, withdrawal/republication, disable/re-enable, and pending authority failure');
 }finally{for(const wait of pending)wait.resolve();await context.close()}
}
