import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import assert from 'node:assert/strict';
import RegionalCalendarWorkspace from '../../src/regional-calendar/RegionalCalendarWorkspace';
import {regionalCalendarPath,regionalCalendarReadPath} from '../../src/regional-calendar/regional-calendar-model';
import {inspectionCapabilityPath,inspectionBase} from '../../src/regional-inspection/inspection-recipient-model';
const g=globalThis as any;
const user={id:'u1',email:'qa@example.invalid',role:'PARTICIPANT' as const,sportAuthorityMode:'SCOPED' as const,customRoleId:null,customRole:null,emailVerifiedAt:'2026-01-01',participantId:null};
const stage={id:'stage',seasonId:'season',seasonName:'Сезон',year:2027,stageNumber:1,name:'Назначенный этап',city:'Минск',date:'2027-01-02T12:00:00.000Z',status:'PUBLISHED'};
const scope={countryCode:'BY',seriesCode:'USD_BY',stageId:'stage'};
const calendar={capability:'NATIONAL_CALENDAR_READ_ONLY_V1',role:'JUDGE',...scope,readAuthorized:true,writeAuthorized:false,globalAuthority:false,stages:[stage]};
const capability='NATIONAL_STAGE_VEHICLE_INSPECTION_CREATE_V1',guard={globalAuthority:false,resultWriteAuthorized:false};
const own={...scope,...guard,capability,role:'JUDGE',inspectionCreateCapability:true,requiresExactTarget:true};
const raw={...guard,capability,stageId:scope.stageId,registrationId:'registration',snapshotOnly:true,canCreate:true,blocker:null,matchedNumber:125,participantNumber:122,car:{brand:'Lada',model:'Vesta'},inspection:null};
const flush=()=>act(async()=>{await new Promise(r=>setTimeout(r,15))});
export async function runInspectionRecipient(){
 const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
 const requests:any[]=[],writes:any[]=[];let mode='ok',calendarRole='JUDGE',current:any=null,late:((value:any)=>void)|undefined;
 g.__inspectionRecipientRequest=async(method:string,path:string,body:any)=>{
  requests.push({method,path,body});
  if(path===regionalCalendarReadPath){assert.equal(method,'GET');return {...calendar,role:calendarRole,stageId:calendarRole==='PARTNER'?null:'stage'}}
  if(path===inspectionCapabilityPath){assert.equal(method,'GET');if(mode==='capability-denied')throw Object.assign(Error('forbidden'),{status:403});return own}
  if(path===inspectionBase+'/number/125'){assert.equal(method,'GET');if(mode==='lookup-denied')throw Object.assign(Error('forbidden'),{status:403});if(mode==='late')return new Promise(resolve=>late=resolve);if(mode==='blocked')return {...raw,canCreate:false,blocker:'REGIONAL_JUDGE_CONSENT_REQUIRED',matchedNumber:null,participantNumber:null,car:null,inspection:null};if(current)return {...raw,canCreate:false,blocker:'REGIONAL_JUDGE_INSPECTION_ALREADY_EXISTS',inspection:{id:current.inspectionId,status:current.status,checkedAt:current.checkedAt}};return raw}
  if(path===inspectionBase&&method==='POST'){
   assert.deepEqual(body,{operationId:body.operationId,registrationId:'registration',status:'FAILED',notes:'Причина отказа'});writes.push(body);
   if(mode==='post-denied')throw Object.assign(Error('forbidden'),{status:403});
   if(mode==='absent')throw Object.assign(Error('not committed'),{status:409});
   current={capability,...guard,registrationId:'registration',stageId:'stage',inspectionId:'inspection',status:'FAILED',checkedAt:'2026-12-30T21:40:00.000Z',replayed:false,externalNotificationDelivered:false};throw Object.assign(Error('Lost response after commit'),{status:503});
  }
  if(path.startsWith(inspectionBase+'/operations/')){assert.equal(method,'GET');assert.equal(path,inspectionBase+'/operations/'+writes.at(-1).operationId);if(mode==='unknown')throw Object.assign(Error('receipt unavailable'),{status:500});if(mode==='absent')return {status:'NOT_FOUND',operationId:writes.at(-1).operationId,capability};return {status:'COMMITTED',operationId:writes.at(-1).operationId,capability,inspection:{...current,replayed:true}}}
  throw Error('Unexpected '+method+' '+path);
 };
 const button=(name:string)=>[...host.querySelectorAll('button')].find(row=>row.textContent?.trim()===name) as HTMLButtonElement|undefined;
 const click=async(name:string)=>{const item=button(name);assert.ok(item,name);assert.equal(item.disabled,false);await act(async()=>item.click());await flush()};
 const input=async(el:HTMLInputElement|HTMLTextAreaElement,value:string)=>{const proto=el.tagName==='TEXTAREA'?window.HTMLTextAreaElement.prototype:window.HTMLInputElement.prototype;await act(async()=>{Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,value);el.dispatchEvent(new window.Event('input',{bubbles:true}));});await flush()};
 const workspace=async(key:string)=>{await act(async()=>root.render(<RegionalCalendarWorkspace key={key} user={user} path={regionalCalendarPath} go={()=>{}} onLogout={async()=>{}}/>));await flush();await flush()};
 const selectNumber=async()=>await input(host.querySelector('input[id="regional-inspection-number"]')!,'125');
 try{
  calendarRole='PARTNER';await workspace('partner');assert.equal(requests.filter(x=>x.path===inspectionCapabilityPath).length,0);assert.equal(button('Найти автомобиль'),undefined);
  calendarRole='JUDGE';mode='capability-denied';await workspace('read-only-judge');assert.equal(requests.filter(x=>x.path===inspectionCapabilityPath).length,1);assert.equal(button('Найти автомобиль'),undefined);
  mode='blocked';await workspace('authorized');assert.match(host.textContent!,/Инспекция автомобиля/);await selectNumber();await click('Найти автомобиль');assert.match(host.textContent!,/Не подтверждены необходимые согласия/);assert.doesNotMatch(host.textContent!,/Lada|Vesta|ОСНОВНОЙ № 122/);assert.equal(button('Проверить и записать'),undefined);
  mode='ok';await click('Найти автомобиль');assert.match(host.textContent!,/Lada Vesta/);assert.match(host.textContent!,/НАКЛЕЙКА № 125 · ОСНОВНОЙ № 122/);
  const failed=host.querySelectorAll<HTMLInputElement>('input[type=radio]')[1];await act(async()=>failed.click());await flush();assert.equal(button('Проверить и записать')?.disabled,true);await input(host.querySelector('textarea')!,'Причина отказа');await click('Проверить и записать');assert.equal(writes.length,0);assert.match(host.textContent!,/После создания изменить или удалить инспекцию/);
  mode='unknown';const before=requests.length;await click('Подтвердить запись инспекции');assert.deepEqual(requests.slice(before).map(x=>x.method),['POST','GET']);assert.equal(writes.length,1);assert.equal(button('Найти автомобиль')?.disabled,true);assert.equal(button('Проверить и записать'),undefined);assert.match(host.textContent!,/Операция ожидает подтверждения/);
  mode='ok';const got=requests.length;await click('Сверить операцию');assert.deepEqual(requests.slice(got).map(x=>x.method),['GET']);assert.equal(writes.length,1);assert.match(host.textContent!,/Инспекция записана/);assert.match(host.textContent!,/Внешнее уведомление не отправлялось/);
  await click('Найти автомобиль');assert.match(host.textContent!,/Инспекция уже выполнена/);assert.equal(button('Проверить и записать'),undefined);
  // A restored BFCache must have no old vehicle or receipt before fresh access.
  mode='capability-denied';await act(async()=>window.dispatchEvent(new window.PageTransitionEvent('pagehide',{persisted:true})));assert.doesNotMatch(host.textContent!,/Lada|Vesta|Инспекция уже выполнена/);
  await act(async()=>window.dispatchEvent(new window.PageTransitionEvent('pageshow',{persisted:true})));await flush();await flush();assert.equal(button('Найти автомобиль'),undefined);
  mode='late';current=null;await workspace('late');await selectNumber();await click('Найти автомобиль');assert.ok(late);await act(async()=>{window.dispatchEvent(new window.Event('usd:session-expired'));late!(raw)});await flush();assert.doesNotMatch(host.textContent!,/Lada|Vesta/);assert.equal(button('Проверить и записать'),undefined);assert.equal(writes.length,1);
  // An authoritative absence is not an invitation to replay: fresh sticker
  // lookup is required. Actual denial never requests a receipt or retries.
  mode='absent';current=null;await workspace('absent');await selectNumber();await click('Найти автомобиль');await act(async()=>host.querySelectorAll<HTMLInputElement>('input[type=radio]')[1].click());await flush();await input(host.querySelector('textarea')!,'Причина отказа');await click('Проверить и записать');const absentStart=requests.length;await click('Подтвердить запись инспекции');assert.deepEqual(requests.slice(absentStart).map(x=>x.method),['POST','GET']);assert.match(host.textContent!,/Выполните новый поиск наклейки/);assert.equal(button('Проверить и записать'),undefined);assert.equal(button('Найти автомобиль')?.disabled,false);
  mode='post-denied';await click('Найти автомобиль');await act(async()=>host.querySelectorAll<HTMLInputElement>('input[type=radio]')[1].click());await flush();await input(host.querySelector('textarea')!,'Причина отказа');await click('Проверить и записать');const deniedStart=requests.length;await click('Подтвердить запись инспекции');assert.deepEqual(requests.slice(deniedStart).map(x=>x.method),['POST']);assert.match(host.textContent!,/Допуск к созданию инспекции не подтверждён/);assert.doesNotMatch(host.textContent!,/Lada|Vesta|Причина отказа/);assert.equal(button('Найти автомобиль'),undefined);assert.equal(writes.length,3);
 }finally{await act(async()=>root.unmount());host.remove();delete g.__inspectionRecipientRequest}
}
