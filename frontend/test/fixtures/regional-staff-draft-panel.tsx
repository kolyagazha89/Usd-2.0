import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import assert from 'node:assert/strict';
import RegionalStaffDraftPanel from '../../src/admin/RegionalStaffDraftPanel';
const testGlobal=globalThis as any;
const roles=[{role:'PARTNER',label:'Партнёр',permissions:['Сезоны и этапы своей страны','Подготовка черновиков этапов','Спортивная статистика своей страны']},{role:'JUDGE',label:'Судья',permissions:['Этапы в назначенной стране или конкретный этап','Регистрация и номера на этапе','Проведение инспекции','Первичный ввод результатов']}];
const countries=[{countryCode:'RU',countryName:'Россия',seriesCode:'RU',seriesName:'USD Россия',enabled:true},{countryCode:'BY',countryName:'Беларусь',seriesCode:'USD_BY',seriesName:'USD Беларусь',enabled:false}];
const path='/competition-contexts/admin/regional-staff/users/u1';
const revision='00112233-4455-4677-8899-aabbccddeeff',nextRevision='00112233-4455-4677-8899-aabbccddee01';
const series={code:'USD_BY',kind:'NATIONAL',countryCode:'BY'};
const season={id:'season-by',year:2027,name:'Сезон',status:'DRAFT',isActive:false,seriesCode:'USD_BY',stageCount:1};
const stage={id:'stage-by',seasonId:'season-by',seriesCode:'USD_BY',stageNumber:1,name:'Этап',city:'Москва',date:'2027-01-01T10:00:00.000Z',hostCountryCode:'RU',status:'DRAFT',registrationOpen:false,kind:'REGULAR',isActiveFinal:false,schedule:null};
const flush=()=>act(async()=>{await new Promise(r=>setTimeout(r,10))});
export async function runRegionalPlanner(){
 const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
 const readbacks:any[]=[],writes:any[]=[];let assignment:any=null,editable=true,mode='ok';
 const projection=()=>({version:1,capability:'REGIONAL_STAFF_DRAFT_ONLY',activationAuthorized:false,userId:'u1',editable,assignment,roles,countries});
 testGlobal.__regionalRequest=async(method:string,p:string,body:any)=>{
  if(method==='GET'){readbacks.push(p);if(p.endsWith('/calendar-authority'))throw Object.assign(Error('authority route absent'),{status:404});if(p.endsWith('/activation-hold'))throw Object.assign(Error('hold disabled'),{status:503,responseBody:{code:'REGIONAL_STAFF_DURABLE_HOLD_DISABLED'}});if(p===path)return projection();if((mode==='deny-season'&&p.includes('/seasons/catalog'))||(mode==='deny-stage'&&p.includes('/stages/catalog')))throw Object.assign(Error('forbidden'),{status:mode==='deny-season'?403:401});if(p.includes('/seasons/catalog'))return {version:1,capability:'READ_ONLY_SEASON_CATALOG',readOnly:true,series,items:[season],pagination:{page:1,limit:30,total:1,pages:1}};return {version:1,capability:'READ_ONLY_STAGE_CATALOG',readOnly:true,series,season,items:[stage],pagination:{page:1,limit:30,total:1,pages:1}}}
  writes.push({method,p,body});assert.equal(body.expectedRevision,assignment?.revision??null);
  if(mode==='deny')throw Object.assign(Error('forbidden'),{status:403});
  if(method==='POST'){assignment=null;return projection()}
  assignment={role:body.role,countryCode:body.countryCode,seriesCode:'USD_BY',stageId:body.stageId,revision:writes.length===1?revision:nextRevision};
  if(mode==='lost')throw Object.assign(Error('network error'),{status:503});return projection();
 };
 const select=(name:string)=>host.querySelector('select[aria-label="'+name+'"]') as HTMLSelectElement;
 const button=(name:string)=>[...host.querySelectorAll('button')].find(row=>row.textContent?.trim()===name) as HTMLButtonElement;
 async function choose(name:string,value:string){const element=select(name);assert.ok(element);await act(async()=>{element.value=value;element.dispatchEvent(new window.Event('change',{bubbles:true}))});await flush();}
 async function click(name:string){const element=button(name);assert.ok(element,name);assert.equal(element.disabled,false,name);await act(async()=>element.click());await flush();}
 try{
  await act(async()=>root.render(<RegionalStaffDraftPanel userId="u1" actorId="central"/>));await flush();
  assert.ok(host.textContent?.includes('не выдаёт права'));assert.equal(host.querySelector('[aria-label="Журнал подготовки регионального назначения"]'),null);assert.equal(button('Сохранить черновик').disabled,true);
  await choose('Региональная роль','PARTNER');await choose('Страна назначения','BY');await click('Сохранить черновик');
  assert.deepEqual(writes[0].body,{expectedRevision:null,role:'PARTNER',countryCode:'BY',stageId:null});
  await choose('Региональная роль','JUDGE');assert.equal(select('Охват судейства').value,'');assert.equal(button('Сохранить черновик').disabled,true);
  await choose('Охват судейства','stage');await choose('Сезон','season-by');await choose('Этап','stage-by');mode='lost';await click('Сохранить черновик');
  assert.match(host.textContent!,/Сохранение не подтверждено/);assert.equal(button('Сохранить черновик').disabled,true);
  assert.deepEqual(writes[1].body,{expectedRevision:revision,role:'JUDGE',countryCode:'BY',stageId:'stage-by'});
  await click('Сверить с сервером');assert.match(host.textContent!,/Только этап · ID: stage-by/);assert.equal(button('Сохранить черновик').disabled,true);assert.equal(writes.length,2);
  mode='deny-season';await click('Обновить');assert.equal(select('Региональная роль'),null);assert.doesNotMatch(host.textContent!,/stage-by/);assert.match(host.textContent!,/Недостаточно прав/);assert.equal(writes.length,2);
  mode='ok';await click('Сверить с сервером');assert.match(host.textContent!,/stage-by/);mode='deny-stage';await choose('Сезон','season-by');assert.equal(select('Региональная роль'),null);assert.doesNotMatch(host.textContent!,/stage-by/);assert.match(host.textContent!,/Недостаточно прав/);assert.equal(writes.length,2);
  mode='ok';await click('Сверить с сервером');
  await click('Отозвать черновик');assert.equal(writes.length,2);await click('Отмена');assert.equal(writes.length,2);
  await click('Отозвать черновик');mode='deny';await click('Подтвердить отзыв');assert.doesNotMatch(host.textContent!,/stage-by/);assert.equal(select('Региональная роль'),null);assert.match(host.textContent!,/Недостаточно прав/);
  mode='ok';editable=false;await click('Сверить с сервером');assert.equal(select('Региональная роль'),null);await click('Отозвать черновик');await click('Подтвердить отзыв');assert.match(host.textContent!,/Назначение пока не создано/);
  assert.equal(writes.length,4);assert.deepEqual(writes[3].body,{expectedRevision:nextRevision});assert.ok(readbacks.length>=5);
 }finally{await act(async()=>root.unmount());host.remove();delete testGlobal.__regionalRequest}
}

export async function runRegionalHoldDenial(){
 const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
 const registered={role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:'stage-by',revision};
 const candidate={role:registered.role,countryCode:registered.countryCode,seriesCode:registered.seriesCode,stageId:registered.stageId,draftRevision:revision,policyDigest:'a'.repeat(64)};
 const hold={status:'NONE',preparationCandidate:candidate,activationAuthorized:false,readAuthorized:false,writeAuthorized:false,sessionRevocationPerformed:false};
 const result=()=>({version:1,capability:'REGIONAL_STAFF_DRAFT_ONLY',activationAuthorized:false,userId:'u1',editable:true,roles,countries,assignment:registered});
 const requests:{method:string;p:string}[]=[];
 let mode='ok',releaseLate:((value:unknown)=>void)|undefined;
 testGlobal.__regionalRequest=async(method:string,p:string)=>{
  requests.push({method,p});
  if(p===path+'/calendar-authority')throw Object.assign(Error('authority route absent'),{status:404});
  if(p===path+'/activation-hold'){
   if(method==='POST'){
    assert.equal(mode,'deny-post');throw Object.assign(Error('forbidden'),{status:401});
   }
   if(mode==='deny-get')throw Object.assign(Error('forbidden'),{status:403});
   if(mode==='late-hold')return new Promise(resolve=>{releaseLate=resolve});
   return hold;
  }
  if(p===path&&method==='GET')return result();
  if(p.includes('/seasons/catalog')){
   if(mode==='deny-season')throw Object.assign(Error('forbidden'),{status:403});
   return {version:1,capability:'READ_ONLY_SEASON_CATALOG',readOnly:true,series,items:[season],pagination:{page:1,limit:30,total:1,pages:1}};
  }
  throw Error('Unexpected request '+method+' '+p);
 };
 const button=(name:string)=>[...host.querySelectorAll('button')].find(row=>row.textContent?.trim()===name) as HTMLButtonElement|undefined;
 const click=async(name:string)=>{const item=button(name);assert.ok(item,name);assert.equal(item.disabled,false);await act(async()=>item.click());await flush()};
 const assertPurged=()=>{assert.match(host.textContent!,/Недостаточно прав/);assert.doesNotMatch(host.textContent!,/stage-by|Беларусь/);assert.equal(host.querySelector('select[aria-label="Региональная роль"]'),null);assert.equal(button('Сохранить черновик'),undefined);assert.equal(button('Отозвать черновик'),undefined);assert.equal(host.querySelector('[aria-label="Журнал подготовки регионального назначения"]'),null);};
 const render=async(key:string,actorId:string)=>{await act(async()=>root.render(<RegionalStaffDraftPanel key={key} userId="u1" actorId={actorId}/>));await flush()};
 try{
  await render('other','central');assert.match(host.textContent!,/stage-by/);assert.ok(button('Записать подготовку'));
  mode='deny-get';await click('Обновить журнал');assertPurged();
  mode='ok';await click('Сверить с сервером');assert.match(host.textContent!,/stage-by/);await click('Записать подготовку');
  const before=requests.length;mode='deny-post';await click('Подтвердить подготовку');assertPurged();assert.deepEqual(requests.slice(before),[{method:'POST',p:path+'/activation-hold'}]);
  mode='ok';await click('Сверить с сервером');assert.ok(button('Обновить журнал'));mode='late-hold';
  await click('Обновить журнал');assert.ok(releaseLate);mode='deny-season';await click('Обновить');assertPurged();
  await act(async()=>releaseLate!(hold));await flush();assertPurged();
  mode='ok';const holdReads=requests.filter(r=>r.p.endsWith('/activation-hold')).length;await render('self','u1');
  assert.match(host.textContent!,/stage-by/);assert.equal(host.querySelector('[aria-label="Журнал подготовки регионального назначения"]'),null);assert.equal(requests.filter(r=>r.p.endsWith('/activation-hold')).length,holdReads);
 }finally{await act(async()=>root.unmount());host.remove();delete testGlobal.__regionalRequest}
}

export async function runActiveAuthorityParent(){
 const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
 const registered={role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:'stage-by',revision};
 const operation='00112233-4455-4677-8899-aabbccddee11',holdId='00112233-4455-4677-8899-aabbccddee12';
 const scope={role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:'stage-by',draftRevision:revision};
 const hold={...scope,status:'STALE_HOLD',operationId:holdId,userId:'u1',generation:1,previousOperationId:null,previousReceiptDigest:null,policyDigest:'a'.repeat(64),receiptDigest:'b'.repeat(64),createdAt:'2026-12-30T21:40:00.000Z',observedSessionCount:1,observedFamilyCount:1,sessionObservationDigest:'c'.repeat(64),replayed:false,blocker:'EFFECTIVE_ACTIVATION_NOT_INSTALLED',preparationCandidate:null,activationAuthorized:false,readAuthorized:false,writeAuthorized:false,sessionRevocationPerformed:false};
 const active={...scope,status:'ACTIVE_READ_ONLY',operationId:operation,generation:1,previousOperationId:null,previousReceiptDigest:null,holdOperationId:holdId,holdReceiptDigest:hold.receiptDigest,readPolicyDigest:'d'.repeat(64),activationReleaseSha:'e'.repeat(40),receiptDigest:'f'.repeat(64),createdAt:'2026-12-30T21:40:00.000Z',revokedSessionCount:1,replayed:false,capability:'NATIONAL_CALENDAR_READ_ONLY_V1',preparation:null,currentReadAuthority:'DISABLED',releaseEnabled:false,writeAuthorized:false,globalAuthority:false};
 let current:any=active,mode='ok';const writes:any[]=[];
 testGlobal.__regionalRequest=async(method:string,p:string,body:any)=>{
  if(p===path+'/event-draft-authority'){if(mode==='deny-partner')throw Object.assign(Error('forbidden'),{status:403});return {capability:'OWN_NATIONAL_EVENT_PROPOSAL_DRAFT_V1',stageCreationAuthorized:false,publishAuthorized:false,financialAuthority:false,globalAuthority:false,status:'NONE',userId:'u1',preparation:null,releaseEnabled:false};}
  if(p===path+'/inspection-create-authority')throw Object.assign(Error('inspection route unavailable'),{status:mode==='deny-inspection'?403:404});
  if(p===path+'/measurement-capture-authority')throw Object.assign(Error('measurement route unavailable'),{status:mode==='deny-measurement'?403:404});
  if(p===path+'/calendar-authority'){
   if(method==='GET'){if(mode==='deny')throw Object.assign(Error('forbidden'),{status:403});return current;}
   assert.equal(method,'POST');writes.push(body);assert.deepEqual(body,{kind:'REVOKED_READ_ONLY',operationId:body.operationId,expectedGeneration:1,previousOperationId:operation,previousReceiptDigest:active.receiptDigest,holdOperationId:holdId,holdReceiptDigest:hold.receiptDigest,draftRevision:revision,readPolicyDigest:active.readPolicyDigest});
   current={...active,status:'REVOKED_READ_ONLY',generation:2,operationId:body.operationId,previousOperationId:operation,previousReceiptDigest:active.receiptDigest,receiptDigest:'9'.repeat(64),currentReadAuthority:'REVOKED'};
   const {preparation,...receipt}=current;return {...receipt,currentReadAuthority:'NOT_EVALUATED'};
  }
  if(p===path+'/activation-hold'&&method==='GET')return hold;
  if(p===path&&method==='GET')return {version:1,capability:'REGIONAL_STAFF_DRAFT_ONLY',activationAuthorized:false,userId:'u1',editable:true,roles,countries,assignment:registered};
  if(p.includes('/seasons/catalog')&&method==='GET')return {version:1,capability:'READ_ONLY_SEASON_CATALOG',readOnly:true,series,items:[season],pagination:{page:1,limit:30,total:1,pages:1}};
  throw Error('Unexpected request '+method+' '+p);
 };
 const button=(name:string)=>[...host.querySelectorAll('button')].find(row=>row.textContent?.trim()===name) as HTMLButtonElement|undefined;
 const click=async(name:string)=>{const item=button(name);assert.ok(item,name);assert.equal(item.disabled,false);await act(async()=>item.click());await flush()};
 try{
  // Build flag defaults off in this fixture; revocation still works. Target
  // mode is deliberately stale LEGACY_RU to prove server ledger controls UI.
  await act(async()=>root.render(<RegionalStaffDraftPanel userId="u1" actorId="central" targetMode="LEGACY_RU"/>));await flush();
  assert.match(host.textContent!,/Серверный выпуск выключен/);
  assert.equal(button('Сохранить черновик')?.disabled,true);assert.equal(button('Отозвать черновик')?.disabled,true);assert.equal(button('Отменить подготовку'),undefined);
  assert.equal(button('Включить календарь (только просмотр)'),undefined);
  await click('Отозвать доступ к календарю');assert.equal(writes.length,0);await click('Подтвердить отзыв и завершение сеансов');assert.equal(writes.length,1);assert.match(host.textContent!,/Учётная запись остаётся SCOPED/);assert.equal(button('Отозвать доступ к календарю'),undefined);assert.equal(button('Включить календарь (только просмотр)'),undefined);assert.equal(button('Отозвать черновик')?.disabled,true);
  mode='deny';await click('Обновить полномочие');assert.match(host.textContent!,/Недостаточно прав/);assert.doesNotMatch(host.textContent!,/stage-by|Беларусь/);assert.equal(host.querySelector('select[aria-label="Региональная роль"]'),null);assert.equal(button('Отозвать черновик'),undefined);
  mode='deny-inspection';current=active;
  await act(async()=>root.render(<RegionalStaffDraftPanel key="inspection-denial" userId="u1" actorId="central" targetMode="SCOPED"/>));await flush();
  assert.match(host.textContent!,/Недостаточно прав/);assert.doesNotMatch(host.textContent!,/stage-by|Беларусь/);assert.equal(host.querySelector('select[aria-label="Региональная роль"]'),null);assert.equal(button('Отозвать доступ к календарю'),undefined);
  mode='deny-partner';
  await act(async()=>root.render(<RegionalStaffDraftPanel key="partner-denial" userId="u1" actorId="central" targetMode="SCOPED"/>));await flush();
  assert.match(host.textContent!,/Недостаточно прав/);assert.doesNotMatch(host.textContent!,/stage-by|Беларусь/);assert.equal(host.querySelector('select[aria-label="Региональная роль"]'),null);assert.equal(button('Отозвать доступ к календарю'),undefined);
  mode='deny-measurement';
  await act(async()=>root.render(<RegionalStaffDraftPanel key="measurement-denial" userId="u1" actorId="central" targetMode="SCOPED"/>));await flush();
  assert.match(host.textContent!,/Недостаточно прав/);assert.doesNotMatch(host.textContent!,/stage-by|Беларусь/);assert.equal(host.querySelector('select[aria-label="Региональная роль"]'),null);assert.equal(button('Отозвать доступ к календарю'),undefined);
 }finally{await act(async()=>root.unmount());host.remove();delete testGlobal.__regionalRequest}
}
