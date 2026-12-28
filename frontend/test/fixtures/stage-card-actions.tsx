import React,{act,useMemo,useState} from 'react';
import {createRoot} from 'react-dom/client';
import assert from 'node:assert/strict';
import {enumLabel} from '../../src/admin/AdminPrimitives';
import {StagesPage} from '../../src/admin/CompetitionPages';
import {StageCardActions} from '../../src/admin/StageCardActions';
import ResourcePage from '../../src/admin/ResourcePage';
import {EntityDetailWorkspace,EntityForm} from '../../src/admin/FormComponents';

const Frame=({children,action,title}:any)=><main><h1>{title}</h1>{action}{children}</main>;
const ErrorPanel=({message}:any)=><p role="alert">{message}</p>;
const Detail=(props:any)=><EntityDetailWorkspace {...props} enumLabel={enumLabel} formatDate={String}/>;
const Form=(props:any)=><EntityForm {...props} enumLabel={String}/>;
const state=globalThis as any;
function Harness({role='ADMIN'}:{role?:string}){
 const [route,setRoute]=useState('/admin/stages');
 const go=(next:string)=>{history.pushState({},'',next);setRoute(next)};
 const RoutedResource=useMemo(()=>function Routed(props:any){return <ResourcePage {...props} PageFrame={Frame} ErrorPanel={ErrorPanel} LoadingPage={Frame} Empty={Frame} EntityForm={Form} EntityDetailModal={Detail} formatCell={v=>typeof v==='boolean'?String(v):v} getPath={(o,p)=>o[p]}/>},[]);
 return <StagesPage go={go} user={{id:'admin',role} as any} routePath={route} ResourcePage={(props:any)=><RoutedResource {...props} go={go} routePath={route}/>} PageFrame={Frame} ErrorPanel={ErrorPanel} LoadingPage={Frame} PanelTitle={Frame} Empty={Frame} enumLabel={String} formatDate={String}/>;
}
export async function runStageCardActions(){
 const root=createRoot(document.getElementById('root')!);
 const flush=async()=>{await act(async()=>{await new Promise(r=>setTimeout(r,20))})};
 const button=(label:string)=>[...document.querySelectorAll('button')].find(b=>b.textContent===label)!;
 const click=async(el:HTMLElement)=>{assert.ok(el,'expected action exists');await act(async()=>el.click());await flush()};
 await act(async()=>root.render(<Harness/>));await flush();
 const row=()=>document.querySelector('tbody tr') as HTMLElement;
 assert.equal(row().querySelectorAll('button').length,2,'only edit and registration toggle belong in the list');
 const stageFilter=document.querySelector('select[aria-label="Статус этапа"]') as HTMLSelectElement;
 assert.ok(stageFilter,'stage status filter must be accessible');
 for(const state of ['DRAFT','PUBLISHED','COMPLETED','CANCELLED'])
  assert.ok([...stageFilter.options].some(option=>option.value===state),'missing '+state);
 await act(async()=>{stageFilter.value='COMPLETED';stageFilter.dispatchEvent(new window.Event('change',{bubbles:true}))});await flush();
 assert.equal(document.querySelectorAll('tbody tr').length,0,'published stage must be absent in completed filter');
 assert.match(document.querySelector('.usd-admin-filter-empty')?.textContent??'',/фильтр/i);
 await click(document.querySelector('button[aria-label="Сбросить фильтры"]') as HTMLElement);
 assert.equal(document.querySelectorAll('tbody tr').length,1,'reset filters restores the stage');
 assert.equal(button('Удалить навсегда'),undefined);
 await click(button('Закрыть регистрацию'));
 assert.deepEqual(state.__stageCalls.at(-1),{method:'PATCH',path:'/stages/stage-11',body:{registrationOpen:false}});
 assert.ok(button('Открыть регистрацию'));
 state.__stageFail=true;await click(button('Открыть регистрацию'));state.__stageFail=false;
 assert.match(document.querySelector('[role="alert"]')!.textContent!,/Изменение недоступно/);
 assert.ok(button('Открыть регистрацию'));
 assert.equal(row().getAttribute('tabindex'),'0','stage rows are reachable from the keyboard');
 state.__criticalPending=true;
 await act(async()=>row().dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true})));await flush();
 assert.match(location.search,/view=stage-11/);
 assert.ok(button('Афиша'));assert.ok(button('Опубликовать результаты'));
 assert.ok(button('Уведомить участников'),'manual service-mail action is in the stage card');
 assert.equal(button('Уведомить участников').hasAttribute('disabled'),false,'critical change enables the action');
 const beforeNotify=state.__stageCalls.length;
 await click(button('Уведомить участников'));
 assert.equal(state.__stageCalls.length,beforeNotify,'mail requires confirmation');
 assert.match(document.querySelector('.stage-critical-details')?.textContent??'',/адрес площадки/);
 await click(button('Подтвердить отправку 1 участникам'));
 assert.deepEqual(state.__stageCalls.at(-1),{
  method:'POST',path:'/stages/stage-11/critical-notice',body:{revision:4,confirmed:true},
 });
 assert.equal(button('Уведомить участников').hasAttribute('disabled'),true,'button is disabled after successful send');

 assert.ok(button('Отменить этап'));assert.ok(button('Удалить навсегда'));
 assert.equal(button('Удалить'),undefined,'cancellation must not masquerade as deletion');
 const before=state.__stageCalls.length;
 await click(button('Опубликовать результаты'));
 assert.equal(state.__stageCalls.length,before,'publication needs confirmation');
 await click(button('Отмена'));
 assert.equal(state.__stageCalls.length,before);
 await click(button('Опубликовать результаты'));
 await click(button('Подтвердить: опубликовать результаты'));
 assert.deepEqual(state.__stageCalls.at(-1),{method:'POST',path:'/stages/stage-11/results-publication',body:{published:true,confirmed:true}});
 assert.ok(button('Скрыть результаты'),'card refreshes after publication');
 await click(button('Отменить этап'));
 assert.equal(state.__stageCalls.at(-1).method,'POST');
 await click(button('Подтвердить отмену этапа'));
 assert.deepEqual(state.__stageCalls.at(-1),{method:'DELETE',path:'/stages/stage-11'});
 assert.equal(button('Отменить этап'),undefined,'cancelled stage cannot be cancelled again');
 await click(button('Удалить навсегда'));
 assert.ok(document.querySelector('[role="dialog"]'));
 assert.equal(document.querySelector('[role="dialog"] .danger-button')?.getAttribute('disabled'),'');
 await click([...document.querySelectorAll('[role="dialog"] button')].find(b=>b.textContent==='Отмена')!);
 await click(button('Редактировать'));
 assert.match(location.pathname,/\/edit$/);
 assert.equal(button('Афиша'),undefined);assert.equal(button('Удалить навсегда'),undefined);
 assert.equal(button('Скрыть результаты'),undefined);
 await click(button('К списку'));
 assert.equal(row().querySelectorAll('button').length,2);
 await click(row());await click(button('Афиша'));
 assert.equal(location.pathname,'/admin/stages/poster');assert.match(location.search,/stageId=stage-11/);
 await act(async()=>root.unmount());
 const readRoot=createRoot(document.getElementById('root')!);
 await act(async()=>readRoot.render(<Harness role="JUDGE"/>));await flush();
 assert.equal(document.querySelector('tbody tr')!.querySelectorAll('button').length,0);
 await click(document.querySelector('tbody tr') as HTMLElement);
 assert.equal(button('Афиша'),undefined);assert.equal(button('Удалить навсегда'),undefined);
 assert.equal(button('Скрыть результаты'),undefined);assert.equal(button('Редактировать'),undefined);
 await act(async()=>readRoot.unmount());

 // Previously published results must not be hidden, re-published or mailed again.
 const finalRoot=createRoot(document.getElementById('root')!);
 const publishedAt='2026-10-12T12:00:00.000Z';
 Object.assign(state.__stageFixture,{stageKind:'FINAL',status:'COMPLETED',resultsPublishedAt:publishedAt});
 state.__pendingProgramme={revision:'a'.repeat(64),classes:['BassRace 129.9','BassRace 139.9'],otherClasses:['SPL / 169.9 (imported)']};
 await act(async()=>finalRoot.render(<Harness/>));await flush();
 await click(row());
 const summary=[...document.querySelectorAll('.detail-grid strong')].map(e=>e.textContent);
 assert.ok(summary.includes('Финал')&&!summary.includes('FINAL'),'readable type in final review');
 assert.ok(summary.includes('2026')&&!summary.includes('season'),'readable season instead of an opaque id');
 const initialCalls=state.__stageCalls.length;
 await click(button('Проверить классы BassRace'));
 assert.match(document.body.textContent!,/BassRace 129.9.*BassRace 139.9/);
 assert.match(document.body.textContent!,/Проверьте также.*не относятся к BassRace.*SPL \/ 169.9/);
 await click(button('Отмена'));
 assert.equal(state.__stageCalls.length,initialCalls);
 await click(button('Проверить классы BassRace'));
 await click(button('Подтвердить классы'));
 assert.deepEqual(state.__stageCalls.slice(initialCalls),[{
  method:'POST',path:'/stages/stage-11/results-publication',body:{confirmed:true,programmeRevision:'a'.repeat(64)},
 }]);
 assert.equal(state.__stageFixture.resultsPublishedAt,publishedAt);
 assert.ok(button('Скрыть результаты'));
 assert.equal(button('Проверить классы BassRace'),undefined);
 await act(async()=>finalRoot.unmount());

 // Exercise an in-place card refresh: metadata and class changes need not alter Stage.updatedAt.
 const revisionRoot=createRoot(document.getElementById('root')!);
 const stage={...state.__stageFixture,updatedAt:'2026-10-12T12:00:00.000Z'};
 const programme=(letter:string,classes:string[])=>({revision:letter.repeat(64),classes});
 const refreshProgramme=async()=>revisionRoot.render(
  <StageCardActions stage={{...stage,pendingBassRaceProgramme:state.__pendingProgramme}} reload={refreshProgramme} go={()=>{}}/>
 );
 const renderProgramme=async()=>{await act(refreshProgramme);await flush()};
 state.__pendingProgramme=programme('b',['BassRace 149.9']);
 await renderProgramme();
 await click(button('Проверить классы BassRace'));
 await click(button('Подтвердить классы'));
 assert.match(document.body.textContent!,/Классы BassRace подтверждены/);
 assert.equal(button('Проверить классы BassRace'),undefined);
 state.__pendingProgramme=programme('c',['BassRace 159.9']);
 await renderProgramme();
 assert.ok(button('Проверить классы BassRace'),'new revision after successful confirmation must be reviewable without remount');
 assert.doesNotMatch(document.body.textContent!,/Классы BassRace подтверждены/);
 await click(button('Проверить классы BassRace'));
 assert.match(document.body.textContent!,/BassRace 159.9/);
 // A refresh while the old confirmation is open must require another explicit review.
 state.__pendingProgramme=programme('d',['BassRace 169.9']);
 const beforeRefresh=state.__stageCalls.length;
 await renderProgramme();
 assert.equal(button('Подтвердить классы'),undefined,'new revision must not silently replace the reviewed programme');
 assert.equal(state.__stageCalls.length,beforeRefresh);
 await click(button('Проверить классы BassRace'));
 assert.match(document.body.textContent!,/BassRace 169.9/);
 state.__programmeFail=true;
 await click(button('Подтвердить классы'));
 assert.deepEqual(state.__stageCalls.at(-1).body,{confirmed:true,programmeRevision:'d'.repeat(64)});
 assert.ok(button('Обновить этап'),'stale confirmation has recovery action');
 state.__programmeFail=false;
 state.__pendingProgramme=programme('e',['BassRace 179.9']);
 await renderProgramme();
 assert.ok(button('Проверить классы BassRace'),'new revision after stale confirmation must be reviewable without remount');
 assert.equal(button('Обновить этап'),undefined);
 await click(button('Проверить классы BassRace'));
 assert.match(document.body.textContent!,/BassRace 179.9/);
 await click(button('Подтвердить классы'));
 assert.deepEqual(state.__stageCalls.at(-1).body,{confirmed:true,programmeRevision:'e'.repeat(64)});
 assert.match(document.body.textContent!,/Классы BassRace подтверждены/);
 await act(async()=>revisionRoot.unmount());
}
