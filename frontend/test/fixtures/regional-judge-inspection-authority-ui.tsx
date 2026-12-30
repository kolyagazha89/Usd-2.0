import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import assert from 'node:assert/strict';
import RegionalJudgeInspectionAuthorityPanel from '../../src/admin/RegionalJudgeInspectionAuthorityPanel';
const g=globalThis as any;
const revision='00112233-4455-4677-8899-aabbccddeeff',calendar='00112233-4455-4677-8899-aabbccddee01';
const assignment={role:'JUDGE' as const,countryCode:'BY',seriesCode:'USD_BY',stageId:'stage',revision};
const preparation={countryCode:assignment.countryCode,seriesCode:assignment.seriesCode,stageId:assignment.stageId,calendarOperationId:calendar,calendarReceiptDigest:'a'.repeat(64),draftRevision:revision,policyDigest:'b'.repeat(64),activationReleaseSha:'c'.repeat(40)};
const guard={globalAuthority:false,resultWriteAuthorized:false};
const authPath='/competition-contexts/admin/regional-staff/users/u1/inspection-create-authority';
const flush=()=>act(async()=>{await new Promise(r=>setTimeout(r,10))});
export async function runInspectionAuthority(){
 const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
 const requests:any[]=[],busy:boolean[]=[];let current:any={status:'NONE',preparation,releaseEnabled:true,...guard},mode='ok',denials=0;
 g.__inspectionUiRequest=async(method:string,path:string,body:any)=>{
  assert.equal(path,authPath);requests.push({method,body});if(method==='GET')return current;
  assert.equal(method,'POST');const activate=body.kind==='ACTIVE_INSPECTION_CREATE';
  if(mode==='deny')throw Object.assign(Error('forbidden'),{status:403});
  assert.deepEqual(body,{kind:activate?'ACTIVE_INSPECTION_CREATE':'REVOKED_INSPECTION_CREATE',operationId:body.operationId,expectedGeneration:activate?0:1,previousOperationId:activate?null:current.operationId,previousReceiptDigest:activate?null:current.receiptDigest,calendarOperationId:calendar,calendarReceiptDigest:preparation.calendarReceiptDigest,draftRevision:revision,policyDigest:preparation.policyDigest});
  current={...preparation,status:body.kind,operationId:body.operationId,generation:body.expectedGeneration+1,previousOperationId:body.previousOperationId,previousReceiptDigest:body.previousReceiptDigest,receiptDigest:(activate?'d':'e').repeat(64),createdAt:'2026-12-30T21:40:00.000Z',revokedSessionCount:2,replayed:false,capability:'NATIONAL_STAGE_VEHICLE_INSPECTION_CREATE_V1',preparation:null,currentInspectionAuthority:activate?'ELIGIBLE':'REVOKED',releaseEnabled:current.releaseEnabled,...guard};
  const {preparation:unused,...receipt}=current;
  if(mode==='lost')throw Object.assign(Error('lost after commit'),{status:503});
  return {...receipt,currentInspectionAuthority:'NOT_EVALUATED'};
 };
 const button=(name:string)=>[...host.querySelectorAll('button')].find(row=>row.textContent?.trim()===name) as HTMLButtonElement|undefined;
 const click=async(name:string)=>{const item=button(name);assert.ok(item,name);assert.equal(item.disabled,false);await act(async()=>item.click());await flush()};
 const render=async(key:string,enabled=true,calendarActive=true,selected:any=assignment)=>{await act(async()=>root.render(<RegionalJudgeInspectionAuthorityPanel key={key} userId="u1" assignment={selected} grantEnabled={enabled} calendarActive={calendarActive} disabled={false} refreshSerial={0} onBusyChange={b=>busy.push(b)} onDenied={()=>denials++}/>));await flush()};
 try{
  const otherRole={...assignment,role:'PARTNER',stageId:null};
  current={status:'NONE',preparation:null,releaseEnabled:true,...guard};const beforeOther=requests.length;await render('other-role-none',true,true,otherRole);assert.equal(requests.length,beforeOther+1);assert.equal(host.querySelector('section'),null);
  current={status:'NONE',preparation,releaseEnabled:true,...guard};
  await render('off',false);assert.match(host.textContent!,/Выдача новых допусков отключена/);assert.equal(button('Выдать допуск к инспекции'),undefined);
  await render('calendar-not-active',true,false);assert.match(host.textContent!,/Сначала требуется отдельное действующее полномочие календаря/);assert.equal(button('Выдать допуск к инспекции'),undefined);
  current={status:'NONE',preparation:null,releaseEnabled:true,...guard};await render('legal-hold');assert.match(host.textContent!,/юридические документы страны/);assert.equal(button('Выдать допуск к инспекции'),undefined);
  current={status:'NONE',preparation,releaseEnabled:true,...guard};await render('on');assert.match(host.textContent!,/Сервер подтвердил подготовку/);await click('Выдать допуск к инспекции');assert.equal(requests.filter(x=>x.method==='POST').length,0);assert.match(host.textContent!,/Прежние сеансы судьи будут завершены/);
  mode='lost';const start=requests.length;await click('Подтвердить выдачу допуска и завершение сеансов');assert.deepEqual(requests.slice(start).map(x=>x.method),['POST','GET']);assert.match(host.textContent!,/Допуск записан/);assert.deepEqual(busy,[true,false]);assert.equal(button('Выдать допуск к инспекции'),undefined);
  current={...current,releaseEnabled:false,currentInspectionAuthority:'DISABLED'};mode='ok';await render('disabled-release',false,false,otherRole);assert.match(host.textContent!,/отзыв по-прежнему возможен/);await click('Отозвать допуск к инспекции');assert.match(host.textContent!,/Существующие инспекции сохраняются/);
  await click('Подтвердить отзыв допуска и завершение сеансов');assert.equal(requests.filter(x=>x.method==='POST').length,2);assert.match(host.textContent!,/Допуск отозван/);assert.equal(button('Выдать допуск к инспекции'),undefined);assert.equal(button('Отозвать допуск к инспекции'),undefined);
  current={status:'NONE',preparation,releaseEnabled:true,...guard};await click('Обновить допуск');assert.match(host.textContent!,/Журнал допуска к инспекции недоступен/);assert.equal(button('Выдать допуск к инспекции'),undefined);
  await render('denial');await click('Выдать допуск к инспекции');mode='deny';const before=requests.length;await click('Подтвердить выдачу допуска и завершение сеансов');assert.equal(denials,1);assert.deepEqual(requests.slice(before).map(x=>x.method),['POST']);assert.equal(host.querySelector('section'),null);
 }finally{await act(async()=>root.unmount());host.remove();delete g.__inspectionUiRequest}
}
