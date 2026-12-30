import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import assert from 'node:assert/strict';
import RegionalStaffHoldPanel from '../../src/admin/RegionalStaffHoldPanel';
const global=globalThis as any;
const revision='00112233-4455-4677-8899-aabbccddeeff',policy='b'.repeat(64),digest='a'.repeat(64);
const guard={activationAuthorized:false,readAuthorized:false,writeAuthorized:false,sessionRevocationPerformed:false};
const assignment={role:'JUDGE' as const,countryCode:'BY',seriesCode:'USD_BY',stageId:'stage-1',revision};
const candidate={...assignment,draftRevision:revision,policyDigest:policy};delete (candidate as any).revision;
const none={status:'NONE',preparationCandidate:candidate,...guard};
const path='/competition-contexts/admin/regional-staff/users/u1/activation-hold';
const flush=()=>act(async()=>{await new Promise(r=>setTimeout(r,10))});
export async function runRegionalHold(){
 const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
 const requests:any[]=[],busyStates:boolean[]=[];let current:any=none,mode='ok';
 const read=()=>{if(mode==='disabled')throw Object.assign(Error('disabled'),{status:503,responseBody:{code:'REGIONAL_STAFF_DURABLE_HOLD_DISABLED'}});if(mode==='unavailable')throw Object.assign(Error('busy'),{status:503});return current};
 global.__regionalRequest=async(method:string,p:string,body:any)=>{
  assert.equal(p,path);requests.push({method,body});if(method==='GET')return read();
  assert.equal(method,'POST');
  assert.equal(body.expectedGeneration,current.generation??0);assert.equal(body.previousOperationId,current.operationId??null);assert.equal(body.previousReceiptDigest,current.receiptDigest??null);
  const scope={role:body.role,countryCode:body.countryCode,seriesCode:body.seriesCode,stageId:body.stageId,draftRevision:body.draftRevision,policyDigest:body.policyDigest};
  assert.deepEqual(scope,candidate);assert.equal(body.role,'JUDGE');
  current={status:body.kind,...scope,operationId:body.operationId,userId:'u1',generation:body.expectedGeneration+1,previousOperationId:body.previousOperationId,previousReceiptDigest:body.previousReceiptDigest,receiptDigest:digest,createdAt:'2026-12-30T21:40:00.000Z',observedSessionCount:2,observedFamilyCount:1,sessionObservationDigest:'c'.repeat(64),replayed:false,blocker:'EFFECTIVE_ACTIVATION_NOT_INSTALLED',preparationCandidate:body.kind==='CANCELLED_HOLD'?candidate:null,...guard};
  const response={...current,preparationCandidate:null};
  if(mode==='lost')throw Object.assign(Error('network error'),{status:503});
  return response;
 };
 const button=(name:string)=>[...host.querySelectorAll('button')].find(row=>row.textContent?.trim()===name) as HTMLButtonElement|undefined;
 const click=async(name:string)=>{const item=button(name);assert.ok(item,name);assert.equal(item.disabled,false);await act(async()=>item.click());await flush()};
 const render=async(key:string,stored:any=assignment)=>{await act(async()=>root.render(<RegionalStaffHoldPanel key={key} userId="u1" assignment={stored} roles={[{role:'JUDGE',label:'Судья',permissions:['Инспекция']}]} countries={[{countryCode:'BY',countryName:'Беларусь',seriesCode:'USD_BY',seriesName:'USD Беларусь',enabled:true}]} disabled={false} onBusyChange={busy=>busyStates.push(busy)} onDraftRefresh={()=>{}} onDenied={()=>{}}/>));await flush()};
 try{
  await render('initial');assert.match(host.textContent!,/Подготовка не записана/);assert.match(host.textContent!,/не меняет права/);assert.match(host.textContent!,/Беларусь/);
  await click('Записать подготовку');assert.equal(requests.filter(x=>x.method==='POST').length,0);
  mode='lost';await click('Подтвердить подготовку');assert.equal(requests.filter(x=>x.method==='POST').length,1);assert.equal(requests.at(-1).method,'GET');assert.match(host.textContent!,/Подготовка записана/);assert.match(host.textContent!,/Ни один не отозван/);
  assert.deepEqual(busyStates,[true,false]);assert.equal(button('Записать подготовку'),undefined);
  current={...current,status:'STALE_HOLD'};mode='ok';await click('Обновить журнал');assert.match(host.textContent!,/Подготовка устарела/);
  await render('changed',null);assert.match(host.textContent!,/прежнему черновику/);await click('Отменить подготовку');await click('Подтвердить отмену подготовки');assert.equal(requests.filter(x=>x.method==='POST').length,2);assert.match(host.textContent!,/Подготовка отменена/);assert.equal(button('Записать подготовку'),undefined);assert.equal(button('Отменить подготовку'),undefined);
  await render('eligible');assert.ok(button('Записать подготовку'));
  mode='unavailable';await click('Обновить журнал');assert.match(host.textContent!,/Не удалось подтвердить журнал/);assert.equal(button('Записать подготовку'),undefined);
  mode='disabled';await click('Обновить журнал');assert.equal(host.querySelector('section'),null);
 }finally{await act(async()=>root.unmount());host.remove();delete global.__regionalRequest}
}
