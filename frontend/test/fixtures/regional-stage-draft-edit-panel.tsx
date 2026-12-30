import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import assert from 'node:assert/strict';
import RegionalStageDraftEditPanel from '../../src/admin/RegionalStageDraftEditPanel';
const global=globalThis as any;
const scope={stageId:'00112233-4455-4677-8899-aabbccddeeff',stageNumber:1,seriesCode:'USD_BY',seasonId:'season',year:2027,hostCountryCode:'BY'};
const raw={version:1,capability:'SCOPED_STAGE_DRAFT_EDIT_V1',stageId:scope.stageId,seriesCode:scope.seriesCode,seasonId:scope.seasonId,year:scope.year,hostCountryCode:scope.hostCountryCode,editable:true,reasonCode:null,snapshot:{name:'Этап',city:'Минск',calendarDate:'2027-01-02',stageNumber:1},editVersion:'a'.repeat(64),readOnly:true,editAuthorized:false};
const flush=()=>act(async()=>{await new Promise(r=>setTimeout(r,10))});
export async function runStageEdit(){
 const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
 const requests:any[]=[];let current=raw,mode='gate',refreshes=0,denials=0,busy:boolean[]=[];
 global.__stageEditRequest=async(method:string,path:string,body:any)=>{
  requests.push({method,path,body});
  const base='/competition-contexts/admin/stages/'+scope.stageId+'/draft-edit';
  if(method==='GET'){
   const parsed=new URL(path,'https://usd.test');assert.equal(parsed.pathname,base);
   assert.deepEqual(Object.fromEntries(parsed.searchParams),{seriesCode:'USD_BY',seasonId:'season',year:'2027',hostCountryCode:'BY'});
   return mode==='gate'?{...current,editable:false,reasonCode:'SCOPED_STAGE_DRAFT_EDIT_GATE_CLOSED',editVersion:null,snapshot:null}:current;
  }
  assert.equal(method,'PATCH');assert.equal(path,base);
  assert.equal(body.expectedEditVersion,current.editVersion);assert.deepEqual(Object.keys(body).sort(),['calendarDate','city','expectedEditVersion','hostCountryCode','name','seasonId','seriesCode','year']);
  if(mode==='denied')throw Object.assign(Error('forbidden'),{status:403});
  current={...current,editVersion:'b'.repeat(64),snapshot:{name:body.name,city:body.city,calendarDate:body.calendarDate,stageNumber:1}};
  if(mode==='lost')throw Object.assign(Error('lost after commit'),{status:503});
  return current;
 };
 const button=(name:string)=>[...host.querySelectorAll('button')].find(row=>row.textContent?.trim()===name) as HTMLButtonElement|undefined;
 const click=async(name:string)=>{const item=button(name);assert.ok(item,name);assert.equal(item.disabled,false);await act(async()=>item.click());await flush()};
 const input=(label:string)=>[...host.querySelectorAll('label')].find(row=>row.textContent?.trim()===label)?.querySelector('input') as HTMLInputElement|undefined;
 async function change(label:string,value:string){const element=input(label);assert.ok(element,label);await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value')!.set!.call(element,value);element.dispatchEvent(new window.Event('input',{bubbles:true}))});await flush();}
 try{
  await act(async()=>root.render(<RegionalStageDraftEditPanel scope={scope} onRefresh={()=>refreshes++} onDenied={()=>denials++} onBusyChange={value=>busy.push(value)} onClose={()=>{}}/>));await flush();
  assert.match(host.textContent!,/Редактирование иностранных черновиков пока отключено/);assert.equal(button('Сохранить отключённый черновик'),undefined);
  mode='ok';await click('Сверить с сервером');assert.equal(input('Название')?.value,'Этап');assert.equal(button('Сохранить отключённый черновик')?.disabled,true);
  await change('Название','Новый этап');await change('Город (необязательно)','');await change('Дата проведения','2027-03-01');
  assert.equal(button('Сохранить отключённый черновик')?.disabled,false);mode='lost';const before=requests.length;
  await click('Сохранить отключённый черновик');assert.deepEqual(requests.slice(before).map(r=>r.method),['PATCH','GET']);assert.equal(refreshes,1);assert.deepEqual(busy,[true,false]);
  assert.match(host.textContent!,/Сервер показывает введённые данные/);assert.equal(input('Название')?.value,'Новый этап');assert.equal(button('Сохранить отключённый черновик')?.disabled,true);
  await change('Название','Ещё изменение');mode='denied';const prior=requests.length;await click('Сохранить отключённый черновик');assert.equal(denials,1);assert.equal(input('Название'),undefined);assert.deepEqual(requests.slice(prior).map(r=>r.method),['PATCH']);
 }finally{await act(async()=>root.unmount());host.remove();delete global.__stageEditRequest}
}
