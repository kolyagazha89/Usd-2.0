import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import assert from 'node:assert/strict';
import RegionalStaffCalendarAuthorityPanel from '../../src/admin/RegionalStaffCalendarAuthorityPanel';
import RegionalCalendarWorkspace,{RegionalCalendarEntry} from '../../src/regional-calendar/RegionalCalendarWorkspace';
import {regionalCalendarPath,regionalCalendarReadPath} from '../../src/regional-calendar/regional-calendar-model';
const g=globalThis as any;
const revision='00112233-4455-4677-8899-aabbccddeeff',holdId='00112233-4455-4677-8899-aabbccddee01';
const assignment={role:'JUDGE' as const,countryCode:'BY',seriesCode:'USD_BY',stageId:'stage',revision};
const preparation={role:assignment.role,countryCode:assignment.countryCode,seriesCode:assignment.seriesCode,stageId:assignment.stageId,holdOperationId:holdId,holdReceiptDigest:'a'.repeat(64),draftRevision:revision,readPolicyDigest:'b'.repeat(64)};
const guard={writeAuthorized:false,globalAuthority:false};
const authPath='/competition-contexts/admin/regional-staff/users/u1/calendar-authority';
const user={id:'u1',email:'qa@example.invalid',role:'PARTICIPANT' as const,sportAuthorityMode:'SCOPED' as const,customRoleId:null,customRole:null,emailVerifiedAt:'2026-01-01'};
const stage={id:'stage',seasonId:'season',seasonName:'Сезон',year:2027,stageNumber:1,name:'Назначенный этап',city:'Минск',date:'2027-01-02T12:00:00.000Z',status:'PUBLISHED'};
const calendar={capability:'NATIONAL_CALENDAR_READ_ONLY_V1',role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:'stage',readAuthorized:true,...guard,stages:[stage]};
const flush=()=>act(async()=>{await new Promise(r=>setTimeout(r,10))});
export async function runCalendarAuthority(){
 const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
 const requests:any[]=[],states:string[]=[],busy:boolean[]=[];let current:any={status:'NONE',preparation,releaseEnabled:true,...guard},mode='ok',denials=0;
 g.__calendarUiRequest=async(method:string,path:string,body:any)=>{
  assert.equal(path,authPath);requests.push({method,body});if(method==='GET')return current;
  assert.equal(method,'POST');
  const activate=body.kind==='ACTIVE_READ_ONLY';
  if(mode==='deny')throw Object.assign(Error('forbidden'),{status:403});
  assert.deepEqual(body,{kind:activate?'ACTIVE_READ_ONLY':'REVOKED_READ_ONLY',operationId:body.operationId,expectedGeneration:activate?0:1,previousOperationId:activate?null:current.operationId,previousReceiptDigest:activate?null:current.receiptDigest,holdOperationId:holdId,holdReceiptDigest:preparation.holdReceiptDigest,draftRevision:revision,readPolicyDigest:preparation.readPolicyDigest});
  current={...preparation,status:body.kind,operationId:body.operationId,generation:body.expectedGeneration+1,previousOperationId:body.previousOperationId,previousReceiptDigest:body.previousReceiptDigest,activationReleaseSha:'d'.repeat(40),receiptDigest:(activate?'c':'e').repeat(64),createdAt:'2026-12-30T21:40:00.000Z',revokedSessionCount:2,replayed:false,capability:'NATIONAL_CALENDAR_READ_ONLY_V1',preparation:null,currentReadAuthority:activate?'ELIGIBLE':'REVOKED',releaseEnabled:current.releaseEnabled,...guard};
  const {preparation:unused,...receipt}=current;
  if(mode==='lost')throw Object.assign(Error('lost after commit'),{status:503});
  return {...receipt,currentReadAuthority:'NOT_EVALUATED'};
 };
 const button=(name:string)=>[...host.querySelectorAll('button')].find(row=>row.textContent?.trim()===name) as HTMLButtonElement|undefined;
 const click=async(name:string)=>{const item=button(name);assert.ok(item,name);assert.equal(item.disabled,false);await act(async()=>item.click());await flush()};
 const render=async(key:string,enabled=true)=>{await act(async()=>root.render(<RegionalStaffCalendarAuthorityPanel key={key} userId="u1" assignment={assignment} targetScoped={false} activateUiEnabled={enabled} canActivate={true} disabled={false} refreshSerial={0} onStateChange={s=>states.push(s)} onBusyChange={b=>busy.push(b)} onDenied={()=>denials++}/>));await flush()};
 try{
  await render('off',false);assert.match(host.textContent!,/Новые активации отключены в этой сборке/);assert.equal(button('Включить календарь (только просмотр)'),undefined);
  await render('on');assert.match(host.textContent!,/Сервер подтвердил точную подготовку/);await click('Включить календарь (только просмотр)');assert.equal(requests.filter(x=>x.method==='POST').length,0);assert.match(host.textContent!,/ограниченный режим SCOPED/);assert.match(host.textContent!,/сеансы будут отозваны/);
  mode='lost';const start=requests.length;await click('Подтвердить включение чтения и завершение сеансов');assert.deepEqual(requests.slice(start).map(x=>x.method),['POST','GET']);assert.match(host.textContent!,/Учётная запись переведена в SCOPED/);assert.deepEqual(busy,[true,false]);assert.equal(states.at(-1),'active');assert.equal(button('Включить календарь (только просмотр)'),undefined);
  current={...current,releaseEnabled:false,currentReadAuthority:'DISABLED'};mode='ok';await render('disabled-release',false);assert.match(host.textContent!,/Терминальный отзыв по-прежнему возможен/);await click('Отозвать доступ к календарю');assert.match(host.textContent!,/прежний режим не восстанавливается/);
  await click('Подтвердить отзыв и завершение сеансов');assert.equal(requests.filter(x=>x.method==='POST').length,2);assert.equal(states.at(-1),'revoked');assert.match(host.textContent!,/Учётная запись остаётся SCOPED/);assert.equal(button('Включить календарь (только просмотр)'),undefined);assert.equal(button('Отозвать доступ к календарю'),undefined);
  current={status:'NONE',preparation,releaseEnabled:true,...guard};await click('Обновить полномочие');assert.match(host.textContent!,/Не удалось подтвердить журнал полномочий/);assert.equal(states.at(-1),'unknown');assert.equal(button('Включить календарь (только просмотр)'),undefined);
  // A new hypothetical projection is authorized only via exact fresh GET.
  current={status:'NONE',preparation,releaseEnabled:true,...guard};await render('denial');await click('Включить календарь (только просмотр)');mode='deny';const before=requests.length;await click('Подтвердить включение чтения и завершение сеансов');assert.equal(denials,1);assert.deepEqual(requests.slice(before).map(x=>x.method),['POST']);assert.equal(host.querySelector('section'),null);
 }finally{await act(async()=>root.unmount());host.remove();delete g.__calendarUiRequest}
}
export async function runRegionalCalendarWorkspace(){
 const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
 const reads:string[]=[],destinations:string[]=[];let mode='ok',resolveLate:((v:unknown)=>void)|undefined;
 g.__calendarUiRequest=async(method:string,path:string)=>{assert.equal(method,'GET');assert.equal(path,regionalCalendarReadPath);reads.push(path);if(mode==='denied')throw Object.assign(Error('forbidden'),{status:403});if(mode==='late')return new Promise(resolve=>{resolveLate=resolve});return calendar;};
 const go=(path:string)=>destinations.push(path);
 const entry=async(key:string,account:any)=>{await act(async()=>root.render(<RegionalCalendarEntry key={key} user={account} go={go}/>));await flush()};
 const workspace=async(key:string,path=regionalCalendarPath)=>{await act(async()=>root.render(<RegionalCalendarWorkspace key={key} user={user} path={path} go={go} onLogout={async()=>{}}/>));await flush()};
 const button=(name:string)=>[...host.querySelectorAll('button')].find(row=>row.textContent?.trim()===name) as HTMLButtonElement|undefined;
 try{
  await entry('legacy',{...user,sportAuthorityMode:'LEGACY_RU'});assert.equal(reads.length,0);assert.equal(host.querySelector('a'),null);
  mode='denied';await entry('scoped-denied',user);assert.equal(reads.length,1);assert.equal(host.querySelector('a'),null);
  mode='ok';await entry('scoped-allowed',user);assert.equal(host.querySelector('a')?.getAttribute('href'),regionalCalendarPath);assert.match(host.textContent!,/Судья · Один назначенный этап · только просмотр/);
  await act(async()=>host.querySelector('a')!.click());assert.deepEqual(destinations,[regionalCalendarPath]);
  const before=reads.length;await workspace('invalid',regionalCalendarPath+'?scope=RU');assert.equal(reads.length,before);assert.match(host.textContent!,/не должна содержать дополнительные параметры/);
  await workspace('active');assert.match(host.textContent!,/Назначенный этап/);assert.match(host.textContent!,/Минск/);assert.match(host.textContent!,/Беларусь/);assert.doesNotMatch(host.textContent!,/USD_BY|\bstage\b/);assert.equal(host.querySelector('time')?.getAttribute('datetime'),'2027-01-02');assert.equal([...host.querySelectorAll('button,a')].some(x=>/админ-панель|редактировать|регистрация на этап/i.test(x.textContent??'')),false);
  mode='denied';await act(async()=>button('Обновить')!.click());await flush();assert.match(host.textContent!,/Доступ не подтверждён/);assert.doesNotMatch(host.textContent!,/Назначенный этап|Минск|Беларусь|USD_BY/);
  mode='ok';await workspace('late');mode='late';await act(async()=>button('Обновить')!.click());await flush();assert.ok(resolveLate);assert.doesNotMatch(host.textContent!,/Назначенный этап|Минск|Беларусь|USD_BY/);
  await act(async()=>{window.dispatchEvent(new window.Event('usd:session-expired'));resolveLate!(calendar)});await flush();assert.match(host.textContent!,/Доступ не подтверждён/);assert.doesNotMatch(host.textContent!,/Назначенный этап|Минск|Беларусь|USD_BY/);
 }finally{await act(async()=>root.unmount());host.remove();delete g.__calendarUiRequest}
}
