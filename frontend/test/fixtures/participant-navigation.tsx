import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import assert from 'node:assert/strict';
import App from '../../src/App';
import MemberDashboard from '../../src/participant/MemberDashboard';
const state=globalThis as any;
const flush=async()=>{await act(async()=>{await new Promise(resolve=>setTimeout(resolve,40))})};
const nav=()=>document.querySelector('.participant-tabs')!;
const link=(label:string)=>[...nav().querySelectorAll<HTMLAnchorElement>('a')].find(element=>element.textContent===label)!;
const click=async(element:HTMLElement)=>{assert.ok(element);await act(async()=>element.click());await flush()};
function active(label:string){assert.equal(nav().querySelector('[aria-current="page"]')?.textContent,label)}
export async function runParticipantNavigation(){
 let profilePatch:any=null;
 let protocolAction:any=null, newsletterAction:any=null;
 state.__patchAction=async(path:string,body:any)=>{
  if(path==='/participants/me')profilePatch=body;
  if(path==='/auth/protocol-consent'){protocolAction=body;return {accepted:true,version:'fixture',legalReady:true};}
  if(path==='/auth/newsletter-consent'){newsletterAction=body;return {consent:body.consent};}
  return {};
 };
 const stage={id:'stage1',name:'Этап USD',date:'2026-11-21T12:00:00Z',registrationOpen:true,status:'PUBLISHED'};
 const car={id:'car1',brand:'Lada',model:'Vesta',isActive:true,configurations:[]};
 state.__getPublic=async(path:string)=>{
  if(path==='/participants/me')return {participant:{id:'p1',firstName:'Иван',lastName:'Тестовый',city:'Тюмень',phone:'+79001111008',team:'Synthetic Existing Team',isPublic:true}};
  if(path==='/stages/public')return [stage];
  if(path==='/participants/me/cars')return [car];
  if(path==='/participants/me/usd-id')return {token:'a'.repeat(48),path:'/usd-id/'+'a'.repeat(48)};
  if(path==='/registrations/me')return [
   {id:'reg1',stageId:stage.id,stage,carId:car.id,car,status:'ACTIVE',classes:[],results:[]},
   {id:'reg2',stageId:'other-stage',stage:{...stage,id:'other-stage',name:'Другой этап USD'},carId:car.id,car,status:'ACTIVE',classes:[],results:[]},
   {id:'cancelled1',stageId:stage.id,stage,carId:car.id,car,status:'CANCELLED',classes:[],results:[]},
   {id:'cancelled-stage',stageId:'off-stage',stage:{...stage,id:'off-stage',name:'Отменённый этап USD',status:'CANCELLED'},carId:car.id,car,status:'ACTIVE',classes:[],results:[]},
  ];
  if(path==='/auth/legal-consent')return {legalReady:false};
  if(path==='/auth/newsletter-consent')return {consent:false};
  if(path==='/auth/protocol-consent')return {legalReady:true,version:'fixture',accepted:false};
   if(path==='/participants/me/publication-consent')return {participantId:'p1',publicProfileEnabled:true,confirmed:true,currentVersion:'fixture-publication',recordedAt:'2026-11-20T12:00:00Z',restrictions:'',publicationPendingReview:false,choices:{identity:true,city:false,team:false,results:false,car:false,profilePhoto:false,carPhoto:false,eventPhoto:false,promotionPhoto:false}};
  return [];
 };
 history.replaceState({},'','/participant?tab=profile');
 let root=createRoot(document.getElementById('root')!);
 try{
  await act(async()=>root.render(<App/>));await flush();active('Профиль');assert.equal(document.querySelector('main h1')?.textContent,'Мой профиль');
  assert.equal([...document.querySelectorAll('label')].some(label=>label.textContent?.startsWith('Команда')),false,'team membership is managed in its dedicated tab, not personal data');
  const saveProfile=[...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='Сохранить профиль');await click(saveProfile!);active('Профиль');assert.match(document.querySelector('[role="status"]')?.textContent??'',/Профиль сохранён/);
  assert.deepEqual(profilePatch,{firstName:'Иван',lastName:'Тестовый',middleName:null,birthDate:null,city:'Тюмень',phone:'+79001111008'},'personal-data save must not write or clear the existing team or unchanged profile visibility');
  assert.equal(link('Команда').getAttribute('href'),'/participant?tab=team');
  const profileLink=(title:string)=>[...document.querySelectorAll<HTMLAnchorElement>('.participant-profile-nav a')].find(a=>a.textContent?.includes(title))!;
  assert.ok(profileLink('Согласия'),'profile offers its own consents section');
  assert.equal(document.querySelector('section[aria-label="Отдельное согласие на публикацию официального протокола"]'),null,'personal data view has no protocol-consent checkbox');
  await click(profileLink('Согласия'));
  assert.equal(new URLSearchParams(location.search).get('section'),'consents');
  assert.match(document.querySelector('main')?.textContent??'',/ФИО и официальный результат/);
  assert.equal(document.querySelector('section[aria-label="Отдельное согласие на публикацию официального протокола"] input[type="checkbox"]')!==null,true);
  await click(document.querySelector<HTMLInputElement>('section[aria-label="Отдельное согласие на публикацию официального протокола"] input[type="checkbox"]')!);
  await click([...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent?.includes('Подтвердить публикацию ФИО'))!);
  assert.deepEqual(protocolAction,{consent:true,version:'fixture'},'separate confirmation saves the visible document version');
  assert.match(document.querySelector('main')?.textContent??'',/Согласие сохранено/);
  assert.ok(profileLink('Согласия').getAttribute('aria-current')==='page');
  await click(document.querySelector<HTMLInputElement>('.newsletter-settings input[type="checkbox"]')!);
  assert.deepEqual(newsletterAction,{consent:true},'newsletter is independent and managed in consents');
  await click(profileLink('Уведомления'));
  assert.equal(document.querySelector('.newsletter-settings'),null,'notification controls contain PUSH, not marketing consent');
  await click(profileLink('Личные данные'));

  assert.equal(document.querySelector('.participant-public-toggle input'),null,'personal details have no duplicate public-profile checkbox');
  assert.ok(document.querySelector('a[href="/participant?tab=profile&section=consents"]'),'visibility is managed in Consents');
  assert.equal(link('Гараж').getAttribute('href'),'/participant?tab=cars');
  await click(link('Гараж'));assert.equal(location.search,'?tab=cars');active('Гараж');assert.equal(document.querySelector('main h1')?.textContent,'Гараж');
  await click(link('Регистрации'));assert.equal(location.search,'?tab=registrations');active('Регистрации');
  const buttons=(scope:ParentNode=document)=>[...scope.querySelectorAll<HTMLButtonElement>('button')];
  const applications=[...document.querySelectorAll('.participant-registration-list>article')];
  const activeEntry=applications.find(row=>row.getAttribute('data-registration-state')==='active')!;
  const cancelledEntry=applications.find(row=>row.getAttribute('data-registration-state')==='cancelled')!;
  const cancelledStage=applications.find(row=>row.textContent?.includes('Отменённый этап USD'))!;
  assert.ok(cancelledStage);
  assert.equal(buttons(cancelledStage).filter(b=>/Офлайн-пропуск|Мой USD ID|Отменить заявку/.test(b.textContent??'')).length,0,'a cancelled stage has no pass even with an active historical entry');

  assert.ok(activeEntry&&cancelledEntry);
  assert.equal(buttons().filter(b=>b.textContent==='Мой USD ID').length,1,'one account pass for active registrations, not a QR per row');
  assert.equal(buttons(activeEntry).filter(b=>b.textContent==='Офлайн-пропуск').length,1);
  assert.equal(buttons().filter(b=>b.textContent==='Офлайн-пропуск').length,2,'each active registration keeps a fallback; the primary account code is shared');
  assert.equal(document.querySelectorAll('.member-usd-id-qr svg,.usd-pass-qr-frame svg').length,0,'registration rows never repeat inline codes');
  assert.equal(buttons(cancelledEntry).filter(b=>/Офлайн-пропуск|Мой USD ID|Отменить заявку/.test(b.textContent??'')).length,0,'cancelled applications have no unusable pass or cancel button');
  assert.ok(buttons(activeEntry).some(b=>b.textContent==='Отменить заявку'),'active applications can still be cancelled');
  await act(async()=>history.back());await flush();active('Гараж');
  await act(async()=>history.forward());await flush();active('Регистрации');
  await click(buttons().find(b=>b.textContent==='Офлайн-пропуск')!);
  assert.equal(new URLSearchParams(location.search).get('pass'),'offline');
  assert.equal(document.querySelectorAll('.usd-pass-qr-frame svg').length,1);
  assert.equal(document.querySelectorAll('.member-usd-id-qr svg').length,0,'an offline pass never sits beside an account QR');
  assert.equal(document.activeElement?.textContent,'Офлайн-пропуск');
  await act(async()=>history.back());await flush();active('Регистрации');
  assert.equal(buttons().filter(b=>b.textContent==='Мой USD ID').length,1,'the list returns to one primary USD ID action');
  assert.equal(buttons().filter(b=>b.textContent==='Офлайн-пропуск').length,2);

  await act(async()=>root.unmount());
  root=createRoot(document.getElementById('root')!);
  await act(async()=>root.render(<App/>));await flush();active('Регистрации');
  await act(async()=>{history.pushState({},'','/participant');window.dispatchEvent(new window.PopStateEvent('popstate'))});await flush();active('Обзор');
  assert.match(document.querySelector('.member-race-card button')?.textContent??'',/Открыть заявку/);
  const setup=[...document.querySelectorAll<HTMLButtonElement>('.participant-journey button')].find(b=>b.textContent?.includes('Настроить оборудование'));assert.ok(setup,'overview explains the next setup step');
  await click(setup!);assert.equal(location.pathname,'/participant/configurations');assert.equal(new URLSearchParams(location.search).get('carId'),'car1');
  await act(async()=>{history.pushState({},'','/participant');window.dispatchEvent(new window.PopStateEvent('popstate'))});await flush();
  assert.match(document.body.textContent??'',/Все ваши автомобили уже заявлены на этот этап/);
  for(const url of ['/participant/car?carId=car1','/participant/configurations?carId=car1']){
   await act(async()=>{history.pushState({},'',url);window.dispatchEvent(new window.PopStateEvent('popstate'))});await flush();
   assert.equal(document.querySelectorAll('.participant-tabs').length,1,'each subpage has one section navigation');active('Гараж');
  }
  await click(link('Профиль'));active('Профиль');
  const previous=location.href;
  const modified=new window.MouseEvent('click',{bubbles:true,cancelable:true,ctrlKey:true});
  link('Профиль').dispatchEvent(modified);
  assert.equal(modified.defaultPrevented,false,'modified clicks keep native anchor behavior');
  assert.equal(location.href,previous);
 }finally{await act(async()=>root.unmount())}
}

export async function runRegistrationJourney(mode='saved'){
 const stage={id:'flow-stage',name:'Финал USD',date:'2026-11-21T12:00:00Z',registrationOpen:true,status:'PUBLISHED'};
 const car={id:'flow-car',brand:'Lada',model:'Vesta',isActive:true};
 const cls={id:'flow-class',name:'Limited 2.0',code:'LIMITED_2_0',direction:{name:'SPL'}};
 const version={id:'flow-version',version:1,audioComponents:[{direction:'SUB',type:'SUBWOOFER',brand:'Test',model:'12',quantity:1}]};
 let submissions=0;let readbackFailures=0;let submitted:any=null;let quoteCalls=0;let releaseQuote:((value:any)=>void)|undefined;const feeMode=mode.startsWith('fee-');const feeQuote=(digest:string,amount:string)=>({status:'QUOTED',quote:{version:1,stageId:stage.id,seasonId:'season',carId:car.id,seriesCode:'RU',hostCountryCode:'RU',currency:{code:'RUB',exponent:2},classIds:[cls.id],lines:[{kind:'BASE',quantity:1,unitMinor:amount,totalMinor:amount}],totalMinor:amount,status:'PAYMENT_REQUIRED',digest:digest.repeat(64)}});let releaseOld:((value:any)=>void)|null=null;let firstConfigurationRequest=true;
 state.__getPublic=async(path:string)=>{
  if(path==='/participants/me')return {participant:{id:'p1',firstName:'Иван',phone:'+79001111008'}};
  if(path==='/stages/public')return [stage];
  if(path==='/participants/me/cars')return [car,{...car,id:'other-car',model:'Granta'}];
  if(path==='/participants/me/usd-id')return {token:'a'.repeat(48),path:'/usd-id/'+'a'.repeat(48)};
  if(path==='/registrations/me'){
   if(!submitted||mode==='unsaved'||mode==='invalid')return [];
   if(mode==='unavailable'||(mode==='lost-then-recovered'&&readbackFailures++===0))throw new Error('Не удалось проверить заявку');
   return [{id:'flow-registration',participantId:'p1',source:'PRE_REGISTRATION',stage,stageId:mode==='other-stage'?'other-stage':stage.id,car,carId:mode==='other-car'?'other-car':car.id,configurationVersionId:mode==='other-configuration'?'stale-version':version.id,status:mode==='cancelled'?'CANCELLED':'ACTIVE',...(feeMode?{entryFee:{status:'UNPAID',cycleStatus:'ACTIVE',currencyCode:'RUB',currencyExponent:2,assessedMinor:'200000',collectedMinor:'0',dueMinor:'200000',creditMinor:'0',...(mode==='fee-lost-unknown'?{}:{quoteDigest:mode==='fee-lost-mismatch'?'c'.repeat(64):submitted.feeQuoteDigest})}}:{}),participant:{lastName:'Тестовый',firstName:'Иван'},participantNumber:7,numbers:[{id:'n7',number:7},{id:'n8',number:8}],classes:[{id:'c7',classId:mode==='other-classes'?'stale-class':cls.id,numberId:'n7',class:cls}]}];
  }
  if(path==='/stages/flow-stage/classes')return [{classId:cls.id,class:cls}];
  if(path==='/cars/flow-car/configurations'){if(firstConfigurationRequest){firstConfigurationRequest=false;return new Promise(resolve=>{releaseOld=resolve})}return [{id:'flow-configuration',name:'На сезон',versions:[version]}]}
  if(path==='/cars/other-car/configurations')return [{id:'other-configuration',name:'Другой автомобиль',versions:[{...version,id:'other-version'}]}];
  if(path==='/auth/legal-consent')return {legalReady:true,version:'fixture',privacyAccepted:true,termsAccepted:true};
  if(path==='/auth/protocol-consent')return {legalReady:true,version:'fixture',accepted:true};
  return [];
 };
 state.__postAction=async(path:string,body:any)=>{
  if(path==='/registrations/me/fee-quote'){quoteCalls++;assert.deepEqual(body,{stageId:stage.id,carId:car.id,classIds:[cls.id]});if(!feeMode||(mode==='fee-required'&&quoteCalls===1))return {status:'DISABLED'};if(mode==='fee-error'||(['fee-unavailable-after-quote','fee-venue-after-quote'].includes(mode)&&quoteCalls>1))throw Object.assign(new Error('Тариф недоступен'),{status:409});if(mode==='fee-stale'&&quoteCalls===1)return new Promise(resolve=>{releaseQuote=resolve});return feeQuote(quoteCalls===1?'a':'b',quoteCalls===1?'200000':'300000');}
  assert.equal(path,'/registrations/me');submissions++;submitted=body;
  if(mode.startsWith('fee-lost'))throw new Error('Ответ потерян');
  if(['fee-changed','fee-required','fee-unavailable-after-quote','fee-venue-after-quote'].includes(mode)&&submissions===1)throw Object.assign(new Error('Тариф изменился'),{status:409,responseBody:{code:mode==='fee-required'?'FEE_QUOTE_REQUIRED':mode==='fee-unavailable-after-quote'?'FEE_TARIFF_UNAVAILABLE':mode==='fee-venue-after-quote'?'FEE_VENUE_RECONCILIATION_REQUIRED':'FEE_QUOTE_CHANGED'}});
  if(mode==='invalid')return {};
  if(mode!=='saved'&&!feeMode){const error=Object.assign(new Error('Ответ сервера потерян'),mode==='rejected'?{status:409}:{});throw error;}
  return {id:'flow-registration'};
 };
 history.replaceState({},'','/participant/register?stageId=flow-stage');
 const root=createRoot(document.getElementById('root')!);
 const button=(label:string)=>{const found=[...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent===label);assert.ok(found,'Missing registration button «'+label+'». Rendered screen: '+(document.querySelector('main')?.textContent??'').slice(0,800));return found};
 const select=async(label:string,value:string)=>{const input=[...document.querySelectorAll<HTMLLabelElement>('.registration-field')].find(l=>l.querySelector('span')?.textContent===label)!.querySelector('select')!;await act(async()=>{input.value=value;input.dispatchEvent(new window.Event('change',{bubbles:true}))});await flush()};
 try{
  await act(async()=>root.render(<App/>));await flush();await flush();
  // Portal loading and stage-class loading settle independently. Wait for the
  // actual registration step instead of assuming two timer ticks are enough.
  for(let attempt=0;attempt<12&&!document.querySelector('.entry-navigation .primary-button');attempt++)await flush();
  assert.equal(button('Перейти к классам').disabled,true);
  await select('Ваш автомобиль',car.id);await select('Ваш автомобиль','other-car');
  await act(async()=>{releaseOld!([{id:'flow-configuration',name:'На сезон',versions:[version]}])});await flush();
  assert.ok(document.querySelector('.registration-field option[value="other-version"]'),'the latest car keeps its equipment when an earlier request finishes late');
  assert.equal(document.querySelector('.registration-field option[value="flow-version"]'),null);
  await select('Ваш автомобиль',car.id);await select('Сохранённое оборудование',version.id);
  assert.equal(button('Перейти к классам').disabled,false);await click(button('Перейти к классам'));
  assert.match(document.querySelector('.entry-task-title h2')?.textContent??'',/В каких классах/);
  assert.equal(button('Проверить заявку').disabled,true);
  assert.equal(document.querySelector('.registration-class-text strong')?.textContent,'Limited 2.0');
  assert.equal(document.querySelector('.registration-class-text small'),null,
   'technical class codes must not appear below names in participant registration');
  assert.equal(document.querySelector('.registration-class-option')?.textContent?.includes('LIMITED_2_0'),false,
   'class code stays in the data model, not on registration cards');
  await click(document.querySelector<HTMLInputElement>('.registration-class-option input')!);
  if(mode==='fee-stale'){for(let i=0;i<8&&!releaseQuote;i++)await flush();assert.ok(releaseQuote);await click(document.querySelector<HTMLInputElement>('.registration-class-option input')!);assert.equal(document.querySelector('.entry-fee-quote'),null);await click(document.querySelector<HTMLInputElement>('.registration-class-option input')!);for(let i=0;i<8&&quoteCalls<2;i++)await flush();assert.equal(quoteCalls,2);await act(async()=>releaseQuote!(feeQuote('a','200000')));await flush();assert.match(document.querySelector('.entry-fee-heading strong')?.textContent??'',/3\s000,00 RUB/);}
  await click(button('Проверить заявку'));
  assert.equal(button('Подтвердить регистрацию').disabled,true,'rules are required even when account legal consent is current');
  await click(button('Изменить классы'));assert.equal(document.querySelector<HTMLInputElement>('.registration-class-option input')!.checked,true);
  await click(button('Назад'));assert.equal(document.querySelectorAll<HTMLSelectElement>('.registration-field select')[1].value,version.id);
  await click(button('Перейти к классам'));await click(button('Проверить заявку'));
  await click(document.querySelector<HTMLInputElement>('.registration-rules-consent input')!);
  if(mode==='fee-error'){for(let i=0;i<8&&!document.querySelector('.entry-fee-status[role=alert]');i++)await flush();assert.ok(document.querySelector('.entry-fee-status[role=alert]'));assert.equal(button('Подтвердить регистрацию').disabled,true);assert.equal(submissions,0);return;}
  for(let i=0;i<8&&button('Подтвердить регистрацию').disabled;i++)await flush();assert.equal(button('Подтвердить регистрацию').disabled,false);if(feeMode&&mode!=='fee-required')assert.match(document.querySelector('.registration-summary .entry-fee-heading strong')?.textContent??'',/\d\s000,00 RUB/);await click(button('Подтвердить регистрацию'));
  const expected={stageId:stage.id,participantId:'p1',carId:car.id,configurationVersionId:version.id,classIds:[cls.id],source:'PRE_REGISTRATION',rulesAccepted:true,...(feeMode&&mode!=='fee-required'?{feeQuoteDigest:(mode==='fee-stale'?'b':'a').repeat(64)}:{})};assert.deepEqual(submitted,expected);
  assert.equal(submissions,1,'a lost response never automatically repeats the POST');
  if(['fee-unavailable-after-quote','fee-venue-after-quote'].includes(mode)){if(mode==='fee-venue-after-quote')assert.match(document.querySelector('.form-error')?.textContent??'',/офлайн-журнал/);assert.equal(button('Подтвердить регистрацию').disabled,true);assert.equal(document.querySelector('.registration-summary .entry-fee-heading strong'),null);for(let i=0;i<8&&!document.querySelector('.registration-summary .entry-fee-status[role=alert]');i++)await flush();assert.ok(document.querySelector('.registration-summary .entry-fee-status[role=alert]'));assert.equal(button('Подтвердить регистрацию').disabled,true);assert.equal(submissions,1);assert.equal(location.pathname,'/participant/register');return;}
  if(mode==='fee-changed'||mode==='fee-required'){assert.match(document.querySelector('.form-error')?.textContent??'',/Тариф изменился/);assert.equal(button('Подтвердить регистрацию').disabled,true);assert.equal(document.querySelector('.registration-summary .entry-fee-heading strong'),null);for(let i=0;i<8&&button('Подтвердить регистрацию').disabled;i++)await flush();assert.equal(submissions,1);assert.match(document.querySelector('.registration-summary .entry-fee-heading strong')?.textContent??'',/3\s000,00 RUB/);await click(button('Подтвердить регистрацию'));assert.equal(submissions,2);assert.deepEqual(submitted,{...expected,feeQuoteDigest:'b'.repeat(64)});}
  if(mode==='lost-then-recovered'){
   assert.equal(location.pathname,'/participant/register');
   await click(button('Проверить сохранение заявки'));
   assert.equal(submissions,1,'manual read-back is not a second POST');
  }
  if(mode==='fee-lost-unknown'||mode==='fee-lost-mismatch'){assert.equal(location.pathname,'/participant/registration');assert.equal(new URLSearchParams(location.search).get('feeCheck'),'unverified');assert.match(document.querySelector('.notice[role=status]')?.textContent??'',/Повторно отправлять заявку не нужно/);assert.equal(submissions,1);return;}
  if(mode==='saved'||mode==='lost'||mode==='lost-then-recovered'||feeMode){
   assert.equal(location.pathname,'/participant/registration-success',mode);
   assert.equal(new URLSearchParams(location.search).get('registrationId'),'flow-registration');
   assert.match(document.querySelector('.usd-registration-success h1')?.textContent??'',/Регистрация успешно сохранена/);
   assert.equal(document.querySelectorAll('.member-usd-id-qr svg[aria-label="Постоянный USD ID"]').length,1);
   assert.equal(document.querySelectorAll('.usd-pass-qr-frame svg').length,0,'a saved registration first shows the account USD ID, not a second sports code');
   assert.match(document.querySelector('.usd-pass-number-grid')?.textContent??'',/№ 007/);
   assert.match(document.querySelector('.usd-pass-number-grid')?.textContent??'',/№ 008/);
  }else{
   assert.equal(location.pathname,'/participant/register',mode+' must not show a success screen');
   assert.equal(document.querySelector('.usd-pass-qr-frame svg'),null);
   assert.ok(document.querySelector('[role="alert"]'),'an unverified write keeps an error visible');
  }
 }finally{await act(async()=>root.unmount())}
}

export async function runDashboardAvailability(){
 const stages=[{id:'first',name:'Первый этап',date:'2027-01-01',registrationOpen:true},{id:'second',name:'Второй этап',date:'2027-02-01',registrationOpen:true}];
 const validConfig={currentVersion:1,versions:[{version:1,audioComponents:[{direction:'SUB',type:'SUBWOOFER',brand:'Deaf Bonce',model:'Example',quantity:1}]}]};
 const cars=[{id:'one',brand:'Lada',model:'Vesta',configurations:[validConfig]}];
 const registrations=stages.map(stage=>({id:'entry-'+stage.id,stageId:stage.id,stage,car:{id:'one'},status:'ACTIVE',stageInspection:stage.id==='first'?{status:'PASSED'}:undefined}));
 const actions:string[]=[];
 const props={participant:{firstName:'Иван'},cars,stages,registrations,onGo:(path:string)=>actions.push(path),onAddCar:()=>{},onRegistration:()=>{},onStageRegistration:(stage:any,carId?:string)=>actions.push(stage.id+(carId?':'+carId:''))};
 const root=createRoot(document.getElementById('root')!);
 try{
  await act(async()=>root.render(<MemberDashboard {...props}/>));
  assert.equal(document.querySelector('.member-race-ticket strong')?.textContent,'—','missing participant number must not render as 00—');
  assert.equal(document.querySelector('.member-more-stages article button')?.textContent,'Открыть заявку');
  await click(document.querySelector<HTMLButtonElement>('.member-more-stages article button')!);assert.equal(actions.at(-1),'/participant/registration?registrationId=entry-second');
  assert.equal(document.querySelector('.member-race-add'),null);
  await act(async()=>root.render(<MemberDashboard {...props} cars={[...cars,{id:'two',brand:'Lada',model:'Granta',configurations:[validConfig]}]}/>));
  await click(document.querySelector<HTMLButtonElement>('.member-race-add')!);assert.equal(actions.at(-1),'first');
  assert.equal(document.querySelector('.member-more-stages article button')?.textContent,'Подать заявку');
  await click(document.querySelector<HTMLButtonElement>('.member-more-stages article button')!);assert.equal(actions.at(-1),'second');
  assert.equal(document.querySelector('.member-readiness-count')?.textContent?.replace(/\s/g,''),'4/4','first car is registered and has passed inspection');
  const second=[...document.querySelectorAll<HTMLButtonElement>('.member-vehicle-selector button')].find(button=>button.textContent==='Lada Granta');
  assert.ok(second,'multiple cars have a switcher');await click(second!);
  assert.equal(second?.getAttribute('aria-pressed'),'true');
  assert.match(document.querySelector('.member-vehicle-copy h3')?.textContent??'',/Granta/);
  assert.equal(document.querySelector('.member-readiness-count')?.textContent?.replace(/\s/g,''),'2/4','unregistered second car must not inherit first car admission');
  assert.match(document.querySelector('.member-race-card .primary-button')?.textContent??'',/Подать заявку/);
  assert.equal(document.querySelector('.member-more-stages article button')?.textContent,'Подать заявку');
  await click(document.querySelector<HTMLButtonElement>('.member-race-card .primary-button')!);assert.equal(actions.at(-1),'first:two');
  await click(document.querySelector<HTMLButtonElement>('.member-readiness li[data-complete="false"] button')!);assert.equal(actions.at(-1),'first:two');
  await click(document.querySelector<HTMLButtonElement>('.member-more-stages article button')!);assert.equal(actions.at(-1),'second:two');
  await click(document.querySelector<HTMLButtonElement>('.member-panel-actions button')!);assert.equal(actions.at(-1),'/participant/configurations?carId=two&stageId=first');
  await act(async()=>root.render(<MemberDashboard {...props} cars={[...cars,{id:'two',brand:'Lada',model:'Granta',isActive:false,configurations:[validConfig]}]}/>));
  assert.equal(document.querySelector('.member-vehicle-selector'),null,'archived selected car is not an eligible vehicle');
  await click(document.querySelector<HTMLButtonElement>('.member-race-card .primary-button')!);assert.equal(actions.at(-1),'/participant/registration?registrationId=entry-first');
  const emptyConfig={currentVersion:1,versions:[{version:1,audioComponents:[]}]};
  await act(async()=>root.render(<MemberDashboard {...props} cars={[{...cars[0],configurations:[emptyConfig]}]}/>));
  assert.equal(document.querySelector('.member-readiness-count')?.textContent?.replace(/\s/g,''),'3/4','an empty saved version must not be marked as configured');
  assert.match(document.querySelector('.member-readiness')?.textContent??'',/Добавьте акустику или сабвуфер/);
  assert.match(document.querySelector('.participant-journey')?.textContent??'',/Настроить оборудование/,'empty saved configuration still offers setup guidance');
  const zeroQuantity={currentVersion:1,versions:[{version:1,audioComponents:[{direction:'SUB',type:'SUBWOOFER',brand:'Test',model:'Test',quantity:0}]}]};
  await act(async()=>root.render(<MemberDashboard {...props} cars={[{...cars[0],configurations:[zeroQuantity]}]}/>));
  assert.equal(document.querySelector('.member-readiness-count')?.textContent?.replace(/\s/g,''),'3/4','zero-quantity equipment cannot complete the checklist');
 }finally{await act(async()=>root.unmount())}
}

export async function runDashboardToRegistration(){
 const stage={id:'dashboard-stage',name:'Открытый этап',date:'2027-01-15',registrationOpen:true,status:'PUBLISHED'};
 const vesta={id:'dashboard-vesta',brand:'Lada',model:'Vesta',isActive:true};
 const granta={id:'dashboard-granta',brand:'Lada',model:'Granta',isActive:true};
 const configurationRequests:string[]=[];
 let writes=0, disqualificationReads=0;
 state.__getPublic=async(path:string)=>{
  if(path==='/participants/me')return {participant:{id:'p1',firstName:'Иван'}};
  if(path==='/participants/me/cars')return [vesta,granta];
  if(path==='/stages/public')return [stage];
  if(path==='/disqualifications/me'){disqualificationReads++;return [];}
  if(path==='/registrations/me')return [{id:'already-entered',stageId:stage.id,stage,carId:vesta.id,car:vesta,status:'ACTIVE',classes:[],results:[]}];
  if(path.startsWith('/cars/')&&path.endsWith('/configurations')){
   configurationRequests.push(path);
   return [{id:'granta-config',name:'Система Granta',versions:[{id:'granta-version',version:1}]}];
  }
  return [];
 };
 state.__postAction=async()=>{writes++;return {}};
 history.replaceState({},'','/participant');
 let root=createRoot(document.getElementById('root')!);
 const render=async()=>{await act(async()=>root.render(<App/>));await flush();await flush()};
 const selected=()=>document.querySelector<HTMLSelectElement>('.registration-field select')?.value;
 try{
  await render();
  await click([...document.querySelectorAll<HTMLButtonElement>('.member-vehicle-selector button')].find(button=>button.textContent==='Lada Granta')!);
  const oldChecks=disqualificationReads;
  await click(document.querySelector<HTMLButtonElement>('.member-race-card .primary-button')!);
  assert.equal(location.pathname,'/participant/register');
  assert.equal(new URLSearchParams(location.search).get('stageId'),stage.id);
  assert.equal(new URLSearchParams(location.search).get('resumeCar'),granta.id);
  for(let i=0;i<8&&selected()!==granta.id;i++)await flush();
  assert.ok(disqualificationReads>oldChecks,'dashboard handoff still rechecks admission');
  assert.equal(selected(),granta.id);
  assert.deepEqual(configurationRequests,['/cars/dashboard-granta/configurations']);
  await act(async()=>root.unmount());
  root=createRoot(document.getElementById('root')!);await render();
  for(let i=0;i<8&&selected()!==granta.id;i++)await flush();
  assert.equal(selected(),granta.id,'reopening the same step does not lose the car');
  assert.equal(writes,0,'opening or reloading a draft must not submit an application');
  assert.ok(configurationRequests.every(path=>path==='/cars/dashboard-granta/configurations'));
 }finally{await act(async()=>root.unmount())}
}

export async function runFullyRegisteredStage(){
 const stage={id:'full-stage',name:'Этап USD',date:'2026-11-21',registrationOpen:true,status:'PUBLISHED'};
 const car={id:'full-car',brand:'Lada',model:'Vesta'};
 state.__getPublic=async(path:string)=>{
  if(path==='/participants/me')return {participant:{id:'p1',firstName:'Иван'}};
  if(path==='/stages/public')return [stage];
  if(path==='/participants/me/cars')return [car];
  if(path==='/registrations/me')return [{id:'full-registration',stage,stageId:stage.id,car,carId:car.id,status:'ACTIVE'}];
  return [];
 };
 history.replaceState({},'','/participant/register?stageId=full-stage');const root=createRoot(document.getElementById('root')!);
 try{
  await act(async()=>root.render(<App/>));await flush();await flush();
  assert.match(document.querySelector('main')?.textContent??'',/Все ваши автомобили уже зарегистрированы/,'repeat registration explains why there are no available cars');
  const open=[...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent?.includes('Открыть мои заявки'));
  assert.ok(open,'provide a way to review existing entries instead of a disabled wizard');await click(open);active('Регистрации');
 }finally{await act(async()=>root.unmount())}
}

export async function runUnavailableStageRegistration(){
 const stages=[{id:'one',name:'Первый кубок',date:'2027-01-01',registrationOpen:true,status:'PUBLISHED'},{id:'two',name:'Второй кубок',date:'2027-02-01',registrationOpen:true,status:'PUBLISHED'}];
 let stageRows:any[]=stages,fail=false;
 state.__getPublic=async(path:string)=>{
  if(path==='/participants/me')return {participant:{id:'p1',firstName:'Иван'}};
  if(path==='/stages/public'){if(fail)throw new Error('Network failure');return stageRows}
  if(path==='/participants/me/cars')return [{id:'car1',brand:'Lada',model:'Vesta'}];
  return [];
 };
 for(const [url,rows] of [['/participant/register?stageId=missing',stages],['/participant/register',[]]] as const){
  stageRows=[...rows];history.replaceState({},'',url);const root=createRoot(document.getElementById('root')!);
  try{await act(async()=>root.render(<App/>));await flush();await flush();assert.equal(Boolean(document.querySelector('.participant-loading')),false,'invalid or empty stage links must not spin forever');assert.match(document.querySelector('main')?.textContent??'',/Этап не найден|Выберите этап/);assert.ok([...document.querySelectorAll('button')].some(b=>b.textContent?.includes('Выбрать этап')))}finally{await act(async()=>root.unmount())}
 }
 stageRows=stages;fail=true;history.replaceState({},'','/participant/register?stageId=one');let root=createRoot(document.getElementById('root')!);
 try{await act(async()=>root.render(<App/>));await flush();await flush();assert.equal(Boolean(document.querySelector('.participant-loading')),false);assert.match(document.querySelector('main')?.textContent??'',/Не удалось загрузить этапы/);fail=false;await click([...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent?.includes('Повторить загрузку'))!);assert.match(document.querySelector('.registration-hero')?.textContent??'',/Первый кубок/)}finally{await act(async()=>root.unmount())}
 history.replaceState({},'','/participant/register?stageId=one');root=createRoot(document.getElementById('root')!);
 try{await act(async()=>root.render(<App/>));await flush();await flush();await act(async()=>{history.pushState({},'','/participant/register?stageId=two');window.dispatchEvent(new window.PopStateEvent('popstate'))});await flush();assert.match(document.querySelector('.registration-hero')?.textContent??'',/Второй кубок/,'history navigation changes the actual registration event')}finally{await act(async()=>root.unmount())}
}
