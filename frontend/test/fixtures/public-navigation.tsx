import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import assert from 'node:assert/strict';
import App from '../../src/App';

const state=globalThis as any;
const stages=[
  {id:'alpha',name:'Этап Альфа',stageNumber:2,date:'2026-09-01T12:00:00Z',status:'COMPLETED',season:{year:2026},resultsPublishedAt:'2026-09-01T18:00:00Z'},
  {id:'beta',name:'Этап Бета',stageNumber:1,date:'2026-08-01T12:00:00Z',status:'COMPLETED',season:{year:2026},resultsPublishedAt:'2026-08-01T18:00:00Z'},
];
const result=(stage:any)=>[{id:'result-'+stage.id,value:150,place:1,participant:{firstName:stage.name},class:{name:'Limited 2.0',unit:'DB',direction:{code:'SPL'}},registration:{stage,car:{brand:'Lada',model:stage.id}}}];
const flush=async()=>{await act(async()=>{await new Promise(resolve=>setTimeout(resolve,35))})};
const click=async(element:HTMLElement)=>{assert.ok(element);await act(async()=>element.click());await flush()};
const stageSelect=()=>document.querySelector<HTMLSelectElement>('.public-stage-select select')!;
function assertStage(id:string){
  assert.equal(stageSelect()?.value,id);
  const stage=stages.find(stage=>stage.id===id)!;
  assert.match(document.querySelector('.public-result-context')?.textContent??'',new RegExp(stage.name));
}
export async function runPublicNavigation(){
  state.__getPublic=async(path:string)=>{
    if(path.startsWith('/stages/public?')&&new URLSearchParams(path.split('?')[1]).get('view')==='calendar')return {data:stages,nextCursor:null,seasons:[2026]};
    if(path==='/stages/public')return stages;
    if(path.startsWith('/stages/public/'))return stages.find(stage=>stage.id===path.split('/').at(-1));
    if(path.startsWith('/results/stage/'))return result(stages.find(stage=>stage.id===path.split('/').at(-1)));
    if(path.startsWith('/site-settings/public'))return {settings:{homepage:{blocks:[{id:'latest-results',enabled:false},{id:'live-results',enabled:false},{id:'participants',enabled:false}]}}};
    return [];
  };
  history.replaceState({},'','/results?stageId=alpha');
  const root=createRoot(document.getElementById('root')!);
  try{
    await act(async()=>root.render(<App/>));await flush();
    assertStage('alpha');
    assert.match(document.querySelector('.score-stage-hero h2')?.textContent??'',/Этап Альфа/);
    assert.ok(document.querySelector('.score-podium .score-place-1 .score-medalist'),'published winner appears in the class podium');
    const scoreFilters=document.querySelector<HTMLDetailsElement>('.score-filters details')!;
    assert.equal(scoreFilters.open,false,'result filters are collapsed initially');
    await click(scoreFilters.querySelector('summary')!);
    assert.equal(scoreFilters.open,true);
    const splDirection=scoreFilters.querySelector<HTMLSelectElement>('select')!;
    await act(async()=>{splDirection.value='SPL';splDirection.dispatchEvent(new window.Event('change',{bubbles:true}))});
    assert.equal(new URLSearchParams(location.search).get('direction'),'SPL');
    const search=document.querySelector<HTMLInputElement>('.score-search input')!;
    await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value')!.set!.call(search,'несуществующий');search.dispatchEvent(new window.Event('input',{bubbles:true}))});await flush();
    assert.equal(document.querySelectorAll('.public-result-card').length,0,'search does not recalculate places or show unrelated rows');
    await click([...document.querySelectorAll<HTMLButtonElement>('.score-count button')].find(button=>button.textContent?.includes('Сбросить'))!);
    assertStage('alpha');
    assert.match(document.title,/Результаты/,'public page title describes the current section');
    assert.equal(document.querySelector('.u-mobile-dock [aria-current="page"]')?.textContent,'Результаты','public dock marks the current section');
    await click([...document.querySelectorAll<HTMLAnchorElement>('.public-nav a')].find(button=>button.textContent==='Этапы')!);
    const cards=[...document.querySelectorAll<HTMLElement>('.public-stage-card')];
    assert.equal(cards.length,2);
    assert.ok(cards[0].textContent?.includes('Этап Альфа'));
    assert.ok(cards[1].textContent?.includes('Этап Бета'));
    const beta=cards.find(card=>card.textContent?.includes('Этап Бета'))!;
    const nestedResults=[...beta.querySelectorAll<HTMLButtonElement>('button')].find(button=>button.textContent?.includes('Результаты этапа'))!;
    await act(async()=>nestedResults.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true})));
    assert.equal(location.pathname,'/stages','a nested action must not trigger the parent card keyboard navigation');
    await click([...beta.querySelectorAll<HTMLAnchorElement>('a')].find(link=>link.textContent?.includes('Об этапе'))!);
    assert.equal(location.pathname,'/stages/beta');
    const protocolLink=document.querySelector<HTMLAnchorElement>('.passport-event-hero a[href="/results?stageId=beta"]');
    assert.ok(protocolLink,'a published stage links directly to the official protocol');
    assert.match(protocolLink.textContent??'',/Результаты этапа/);
    await click(protocolLink);
    assert.equal(location.search,'?stageId=beta');
    assertStage('beta');

    await act(async()=>{stageSelect().value='alpha';stageSelect().dispatchEvent(new window.Event('change',{bubbles:true}))});await flush();
    assert.equal(location.search,'?stageId=alpha','the stage selector must update the shareable URL');
    assertStage('alpha');
    await act(async()=>history.back());await flush();
    assert.equal(location.search,'?stageId=beta');assertStage('beta');
    await act(async()=>history.forward());await flush();
    assert.equal(location.search,'?stageId=alpha');assertStage('alpha');

    await act(async()=>{stageSelect().value='';stageSelect().dispatchEvent(new window.Event('change',{bubbles:true}))});await flush();
    assert.equal(location.search,'?stageId=');
    assert.equal(stageSelect().value,'');
    assert.equal(document.querySelectorAll('.public-result-card').length,0,'an intentional empty selection must not auto-discover another stage');

    // A browser navigation to the bare results URL should discover results again.
    await act(async()=>{history.pushState({},'','/results');window.dispatchEvent(new window.PopStateEvent('popstate'))});await flush();await flush();
    assertStage('alpha');

    // An explicit link in browser history must replace the auto-discovered selection.
    await act(async()=>{history.pushState({},'','/results?stageId=beta');window.dispatchEvent(new window.PopStateEvent('popstate'))});await flush();
    assertStage('beta');
  }finally{await act(async()=>root.unmount())}
}

export async function runPublicBootstrap(){
 let finish:(value:any)=>void=()=>{};state.__publicRefresh=()=>new Promise(resolve=>{finish=resolve});state.__getPublic=async()=>[];history.replaceState({},'','/');const root=createRoot(document.getElementById('root')!);
 try{await act(async()=>root.render(<App/>));await flush();assert.ok(document.querySelector('header'),'public navigation must render while session refresh is pending');assert.ok(document.querySelector('main'),'public content must not wait on authentication');}
 finally{await act(async()=>{finish({user:null})});await act(async()=>root.unmount());delete state.__publicRefresh;}
}

export async function runSignedInPublicAccess(){
 const requested:string[]=[];
 const officialClass={name:'Limited 2.0',unit:'DB',direction:{name:'SPL'}};
 const entry={id:'other-entry',stage:stages[0],car:{brand:'Lada',model:'Vesta'},classes:[{class:officialClass}]};
 const person={id:'other-person',lastName:'Петров',firstName:'Пётр',team:'Команда Тест',isPublic:true,
  cars:[{id:'other-car',brand:'Lada',model:'Vesta'}],registrations:[
   {...entry,results:[{id:'result-alpha',value:150,unit:'DB',place:1,registrationClass:{class:officialClass}}]},
   {...entry,id:'pending-entry',stage:{...stages[1],id:'pending'},results:[]},
   {...entry,id:'blocked-entry',stage:{...stages[1],id:'blocked'},results:[]},
  ]};
 state.__accountUser={id:'my-account',email:'member@example.test',role:'PARTICIPANT',participantId:'my-person'};
 state.__getPublic=async(path:string)=>{
  requested.push(path);
  if(path==='/results/registration/other-entry')return result(stages[0]);
  if(path==='/cars/other-car')return {...person.cars[0],participant:person};
  if(path.startsWith('/participants/directory'))return {data:[person],nextCursor:null};
  if(path==='/participants/other-person')return person;
  if(path==='/participants/me')return {participant:{id:'my-person',firstName:'Мой профиль'}};
  if(path==='/participants/me/publication-consent')return {participantId:'my-person',publicProfileEnabled:true};
  if(path.startsWith('/stages/public?')&&new URLSearchParams(path.split('?')[1]).get('view')==='calendar')return {data:stages,nextCursor:null,seasons:[2026]};
    if(path==='/stages/public')return stages;
  if(path.startsWith('/site-settings/public'))return {settings:{}};
  return [];
 };
 history.replaceState({},'','/participants');
 const root=createRoot(document.getElementById('root')!);
 try{
  await act(async()=>root.render(<App/>));await flush();await flush();
  assert.equal(document.querySelectorAll('[aria-label="Поиск участника"]').length,1,'a participant session must open the public participant directory');
  assert.equal(document.querySelector('.participant-portal'),null,'public profiles never render the viewer own cabinet');
  await click(document.querySelector<HTMLAnchorElement>('.ath-card')!);
  assert.equal(location.pathname,'/participants/other-person');assert.match(document.querySelector('.ath-profile-info')?.textContent??'',/Петров Пётр/);
  const historyTab=[...document.querySelectorAll<HTMLButtonElement>('.ath-tabs button')].find(b=>b.textContent==='Результаты');
  assert.ok(historyTab,'public athlete passport exposes the results tab');
  await click(historyTab);
  assert.match(document.body.textContent??'',/история участия/i);
  assert.ok(!requested.includes('/results/registration/other-entry'),'results load only when the visitor requests them');
  assert.deepEqual([...document.querySelectorAll<HTMLAnchorElement>('.p-history-entry a[href^="/results?stageId="]')]
   .map(link=>[link.getAttribute('href'),link.textContent]),[['/results?stageId=alpha','Официальный протокол']],
   'Only a group with published official results offers a protocol, before expanding details');
  const resultsButton=[...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent?.includes('Показать результаты'));
  assert.ok(resultsButton,'public profiles offer published achievements for each entry');
  await click(resultsButton);
  assert.match(document.querySelector('.p-entry-results')?.textContent??'',/150/);
  assert.match(document.querySelector('.p-entry-results')?.textContent??'',/1 место/);
  assert.ok(document.querySelector('a[href="/results?stageId=alpha"]'));
  assert.ok(!requested.some(p=>p.startsWith('/statistics')),'public achievements never use administrator APIs');
  await act(async()=>history.back());await flush();assert.ok(document.querySelector('[aria-label="Поиск участника"]'));
  for(const path of ['/teams','/cars','/news','/partners','/documents','/contacts','/about','/rules','/privacy','/terms','/consent','/stages','/records','/results']){
   await act(async()=>{history.pushState({},'',path);window.dispatchEvent(new window.PopStateEvent('popstate'))});await flush();
   assert.ok(document.querySelector('.usd-live'),path+' remains public for signed-in members');
   assert.equal(document.querySelector('.participant-portal'),null,path+' does not switch to the cabinet');
   if(path==='/cars'){
    assert.equal(requested.includes('/cars/'),false,'the public car directory must not call the private car list');
    assert.ok(document.querySelector('a[href="/participants?garage=1"]'),'legacy catalog points to athletes with public garages');
    assert.equal(document.querySelector('a[href="/cars/other-car"]'),null,'separate public car catalog is retired');
    await click(document.querySelector<HTMLAnchorElement>('a[href="/participants?garage=1"]')!);
    await click(document.querySelector<HTMLAnchorElement>('.ath-card')!);
    await click([...document.querySelectorAll<HTMLButtonElement>('.ath-tabs button')].find(x=>x.textContent==='Гараж')!);
    await click(document.querySelector<HTMLButtonElement>('.passport-car-card')!);
    assert.match(document.querySelector('.passport-car-hero')?.textContent??'',/Lada Vesta/);
    assert.equal(location.pathname,'/participants/other-person','car passport remains inside the participant profile');
    await act(async()=>{history.pushState({},'','/cars/other-car');window.dispatchEvent(new window.PopStateEvent('popstate'))});await flush();
    assert.match(document.querySelector('.p-car-banner')?.textContent??'',/Lada Vesta/,'legacy deep car links still work');
   }
  }
 }finally{await act(async()=>root.unmount());state.__accountUser=null}
}

export async function runRulesSearch(){
 const blocks=[{type:'heading',level:1,text:'1. Классы SPL'},{type:'heading',level:2,text:'Limited 2.0'},{type:'paragraph',text:'SPL Limited 2.0'},{type:'paragraph',text:'Бюджет не более 45000 рублей.'},{type:'table',rows:[['Оборудование','Лимит'],['Усилитель','4000 Вт']]},{type:'heading',level:1,text:'2. Судейство'},{type:'paragraph',text:'Решение принимает судья.'}];
 state.__getPublic=async(path:string)=>path.startsWith('/site-settings/public')?{settings:{registration:{rulesDocument:{published:{blocks}}}}}:[];
 history.replaceState({},'','/rules');const root=createRoot(document.getElementById('root')!);
 const type=async(value:string)=>{await act(async()=>{const input=document.querySelector<HTMLInputElement>('[aria-label="Поиск по регламенту"]')!;Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new window.Event('input',{bubbles:true}))});await flush()};
 try{
  await act(async()=>root.render(<App/>));await flush();
  await type('Limited');
  assert.match(document.querySelector('.public-rules-rich-document')?.textContent??'',/45000/,'a class search keeps the restrictions following its name');
  assert.match(document.querySelector('nav[aria-label="Оглавление регламента"]')?.textContent??'',/Классы SPL/,'search retains the matching section title');
  assert.match(document.querySelector('.public-rules-rich-document')?.textContent??'',/Решение принимает судья/,'search keeps every approved section in context');
  assert.ok(document.querySelector('.public-rules-rich-document mark'),'search highlights matching text');
  await type('Классы SPL');assert.match(document.querySelector('.public-rules-rich-document')?.textContent??'',/45000/,'parent heading search includes nested classes and limits');
  await type('Усилитель');assert.match(document.querySelector('nav[aria-label="Оглавление регламента"]')?.textContent??'',/Классы SPL/,'a nested match keeps its parent heading');assert.equal(document.querySelectorAll('.public-rules-rich-document table tr').length,2,'table context and headers are preserved');
  await type('небывалыйпоиск');assert.match(document.querySelector('[role="status"]')?.textContent??'',/Ничего не найдено/);assert.match(document.querySelector('.public-rules-document')?.textContent??'',/45000/,'a failed search preserves the regulation');
  await type('');assert.match(document.querySelector('.public-rules-rich-document')?.textContent??'',/Решение принимает судья/);
 }finally{await act(async()=>root.unmount())}
}

export async function runPrereleaseErrors(){
 state.__accountUser=null;
 state.__getPublic=async(path:string)=>path.startsWith('/site-settings/public')?{settings:{}}:[];
 history.replaceState({},'','/stages/%E0%A4%A');let root=createRoot(document.getElementById('root')!);
 try{await act(async()=>root.render(<App/>));await flush();assert.ok(document.querySelector('header'),'malformed links retain site navigation');assert.match(document.querySelector('main')?.textContent??'',/не найден/i)}finally{await act(async()=>root.unmount())}
 let attempts=0;
 state.__getPublic=async(path:string)=>{
  if(path==='/participants/missing')throw Object.assign(new Error('not found'),{status:404});
  if(path==='/participants/retry'){if(++attempts===1)throw new Error('network failure');return {id:'retry',firstName:'Успех',cars:[],registrations:[]}}
  if(path==='/stages/public/offline')throw new Error('network failure');
  if(path.startsWith('/site-settings/public'))return {settings:{}};return [];
 };
 for(const path of ['/participants/missing','/participants/retry','/stages/offline']){
  history.replaceState({},'',path);root=createRoot(document.getElementById('root')!);
  try{
   await act(async()=>root.render(<App/>));await flush();
   const main=document.querySelector('main')!;
   if(path.endsWith('missing')){assert.match(main.textContent??'',/Участник не найден/);assert.ok(main.querySelector('a[href="/participants"]'),'closed or missing profiles offer the public directory');assert.equal(main.querySelector('[role="alert"]'),null)}
   else {assert.ok(main.querySelector('[role="alert"]'),'network failure has an error alert');assert.match(main.textContent??'',/Не удалось|Проверьте соединение/,'network failure must not be described as a missing entity');assert.doesNotMatch(main.textContent??'',/Этап не найден/);const retry=[...main.querySelectorAll<HTMLButtonElement>('button')].find(b=>/Попробовать ещё раз|Повторить загрузку/.test(b.textContent??''));assert.ok(retry);if(path.includes('/participants/')){await click(retry);assert.match(main.textContent??'',/Успех/)}}
  }finally{await act(async()=>root.unmount())}
 }
}
export async function runResultProfileLinks(){
 state.__accountUser=null;
 const rows=[{...result(stages[0])[0],id:'public',registration:{stage:stages[0],participant:{id:'public-person',firstName:'Открытый',isPublic:true,publicProfileAvailable:true},car:{brand:'Lada',model:'Vesta'}}},{...result(stages[0])[0],id:'private',participant:null,registration:{stage:stages[0],participant:{id:'private-person',lastName:'Участник скрыт',isPublic:false}}}];
 // Prefer the public API participant identity, not a fixture-level fallback.
 delete (rows[0] as any).participant;
 state.__getPublic=async(path:string)=>path==='/stages/public'?stages:path.startsWith('/results/stage/')?rows:path.startsWith('/site-settings/public')?{settings:{}}:[];
 history.replaceState({},'','/results?stageId=alpha');const root=createRoot(document.getElementById('root')!);
 try{await act(async()=>root.render(<App/>));await flush();assert.ok(document.querySelector('.public-result-card a[href="/participants/public-person"]'),'published result links to the public competitor profile');assert.equal(document.querySelector('a[href="/participants/private-person"]'),null,'hidden competitor identities never link to a profile')}finally{await act(async()=>root.unmount())}
}
export async function runRecordProfileLinks(){
 state.__accountUser=null;
 const record={id:'record-public',value:150,class:{name:'Limited 2.0',unit:'DB',direction:{name:'SPL'}},stage:stages[0]};
 const records=[{...record,participant:{id:'public-person',firstName:'Открытый',isPublic:true,publicProfileAvailable:true}},{...record,id:'record-nested',result:{registration:{participant:{id:'nested-person',firstName:'Вложенный',isPublic:true,publicProfileAvailable:true}}}},{...record,id:'record-private',participant:{id:'private-person',firstName:'Скрытый',isPublic:false}}];
 state.__getPublic=async(path:string)=>path==='/records/current'?records:path.startsWith('/site-settings/public')?{settings:{}}:path==='/participants/public-person'?{id:'public-person',firstName:'Открытый',cars:[],registrations:[]}:[];
 history.replaceState({},'','/records');const root=createRoot(document.getElementById('root')!);
 try{
  await act(async()=>root.render(<App/>));await flush();
  const link=document.querySelector<HTMLAnchorElement>('.public-record-card a[href="/participants/public-person"]');
  assert.ok(link,'record holder links to their public achievements');
  assert.ok(document.querySelector('.public-record-card a[href="/participants/nested-person"]'),'record resolves the competitor through its result');
  assert.equal(document.querySelector('a[href="/participants/private-person"]'),null,'a hidden record holder has no public profile link');
  await click(link);assert.equal(location.pathname,'/participants/public-person');assert.match(document.querySelector('.ath-profile-info')?.textContent??'',/Открытый/);
 }finally{await act(async()=>root.unmount())}
}
export async function runRegistrationContext(){
 state.__accountUser=null;state.__getPublic=async(path:string)=>path==='/stages/public/alpha'?{...stages[0],name:'Выбранный кубок'}:path.startsWith('/site-settings/public')?{settings:{legal:{legalApproved:true,ipName:'USD',privacyText:'policy',consentText:'consent',termsText:'terms'}}}:[];
 history.replaceState({},'','/login?next=%2Fparticipant%2Fregister%3FstageId%3Dalpha');const root=createRoot(document.getElementById('root')!);
 try{await act(async()=>root.render(<App/>));await flush();assert.match(document.querySelector('.login-card')?.textContent??'',/Выбранный кубок/,'login retains visible event context');await click([...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>/Нет аккаунта/.test(b.textContent??''))!);const password=document.querySelector<HTMLInputElement>('input[autocomplete="new-password"]')!;const hint=password.getAttribute('aria-describedby');assert.ok(hint&&document.getElementById(hint)?.textContent?.includes('8'),'password constraints are visible and associated with the field')}finally{await act(async()=>root.unmount())}
}

export async function runCommunityNavigationRace(){
 state.__accountUser=null;let finish:(v:any)=>void=()=>{};
 state.__getPublic=async(path:string)=>path.startsWith('/participants/directory')?new Promise(resolve=>{finish=resolve}):path.startsWith('/site-settings/public')?{settings:{}}:[];
 history.replaceState({},'','/participants');const root=createRoot(document.getElementById('root')!);
 try{await act(async()=>root.render(<App/>));await flush();await click([...document.querySelectorAll<HTMLAnchorElement>('.public-nav a')].find(a=>a.textContent==='Новости')!);assert.equal(location.pathname,'/news');assert.equal(document.querySelector('[aria-label="Загружаем страницу"]'),null,'leaving an unfinished directory request must not leave news loading forever');assert.match(document.querySelector('main')?.textContent??'',/Новые истории/)}finally{await act(async()=>finish([]));await act(async()=>root.unmount())}
}

export async function runGuestPrivateEntry(){
 state.__accountUser=null;state.__getPublic=async(path:string)=>path==='/stages/public/alpha'?{id:'alpha',name:'Выбранный кубок'}:path.startsWith('/site-settings/public')?{settings:{}}:[];
 history.replaceState({},'','/participant/register?stageId=alpha');const root=createRoot(document.getElementById('root')!);
 try{await act(async()=>root.render(<App/>));await flush();await flush();assert.equal(location.pathname,'/login','expired/anonymous participant registration links lead to login');assert.equal(new URLSearchParams(location.search).get('next'),'/participant/register?stageId=alpha');assert.match(document.querySelector('.login-card')?.textContent??'',/Выбранный кубок/)}finally{await act(async()=>root.unmount())}
}

export async function runHallSamePathFilterReset(){
 state.__getPublic=async(path:string)=>{
  if(path.startsWith('/site-settings/public'))return {settings:{features:{sportShowcase:true}}};
  if(path==='/sport-achievements/filters')return {years:[2026],classes:[]};
  return [];
 };
 history.replaceState({},'','/hall-of-fame?view=titles');
 const root=createRoot(document.getElementById('root')!);
 try{
  await act(async()=>root.render(<App/>));await flush();
  const hall=()=>document.querySelector<HTMLElement>('[data-hall-view]');
  const menu=()=>document.querySelector<HTMLAnchorElement>('.public-nav a[href="/hall-of-fame"]')!;
  assert.equal(hall()?.dataset.hallView,'titles','deep link selects title view');
  await click(menu());
  assert.equal(location.search,'');
  assert.equal(hall()?.dataset.hallView,'awards','navigation to canonical hall URL restores default filter');
  await click(document.querySelector<HTMLButtonElement>('[aria-label="Разделы Зала славы"] button[aria-label="Титулы сезонов"]')!);
  assert.equal(hall()?.dataset.hallView,'titles');
  assert.equal(location.search,'?view=titles');
  await click(menu());
  assert.equal(location.search,'');
  assert.equal(hall()?.dataset.hallView,'awards','canonical link also restores default when router path had not changed');
 }finally{await act(async()=>root.unmount())}
}
