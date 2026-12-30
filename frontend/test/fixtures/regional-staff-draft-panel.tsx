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
  if(method==='GET'){readbacks.push(p);if(p===path)return projection();if((mode==='deny-season'&&p.includes('/seasons/catalog'))||(mode==='deny-stage'&&p.includes('/stages/catalog')))throw Object.assign(Error('forbidden'),{status:mode==='deny-season'?403:401});if(p.includes('/seasons/catalog'))return {version:1,capability:'READ_ONLY_SEASON_CATALOG',readOnly:true,series,items:[season],pagination:{page:1,limit:30,total:1,pages:1}};return {version:1,capability:'READ_ONLY_STAGE_CATALOG',readOnly:true,series,season,items:[stage],pagination:{page:1,limit:30,total:1,pages:1}}}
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
  await act(async()=>root.render(<RegionalStaffDraftPanel userId="u1"/>));await flush();
  assert.ok(host.textContent?.includes('не выдаёт права'));assert.equal(button('Сохранить черновик').disabled,true);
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
