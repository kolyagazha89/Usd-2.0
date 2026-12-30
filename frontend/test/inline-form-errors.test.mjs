import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';

test('registration search and configuration errors are local to the action',async t=>{
 const base=path.dirname(fileURLToPath(import.meta.url)),scratch=await mkdtemp(path.join(base,'.inline-errors-'));
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/admin/inspections'});
 const globals={window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,location:dom.window.location,history:dom.window.history,IS_REACT_ACT_ENVIRONMENT:true};
 const previous=new Map(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 try{
  for(const [key,value] of Object.entries(globals))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  globalThis.__formGet=async url=>url==='/participants/lookup'?[{id:'person',lastName:'Тестовый',firstName:'Участник'}]:url==='/site-settings/public'?{settings:{legal:{legalApproved:true,legalVersion:'test',ipName:'USD',privacyText:'test',consentText:'test',termsText:'test',documents:{officialProtocolConsent:{targetId:'legal-document-officialProtocolConsent-test',url:'/test'}}}}}:url.includes('/cars')?[{id:'car',brand:'Lada',model:'Vesta'}]:url.endsWith('/classes')?[{classId:'class',class:{id:'class',name:'Тестовый класс',direction:{id:'spl',name:'SPL'}}}]:[];
  const outfile=path.join(scratch,'forms.mjs');
  await build({stdin:{contents:"export {InspectionRegistrationModal,InspectionDetailPage} from './InspectionsPage';export {ConfigurationEditor} from './ConfigurationsPage';export {ResultEditor} from './ResultsPage'",resolveDir:path.join(base,'../src/admin'),loader:'tsx'},bundle:true,platform:'node',format:'esm',jsx:'automatic',outfile,packages:'external',loader:{'.css':'empty'},plugins:[{name:'test-boundaries',setup(b){
   b.onLoad({filter:/InspectionsPage\.tsx$/},async args=>({loader:'tsx',contents:await readFile(args.path,'utf8')+'\nexport {InspectionRegistrationModal,InspectionDetailPage};'}));
   b.onLoad({filter:/ResultsPage\.tsx$/},async args=>({loader:'tsx',contents:await readFile(args.path,'utf8')+'\nexport {ResultEditor};'}));
   b.onLoad({filter:/[\\/]api\.ts$/},()=>({loader:'ts',contents:'export const readVenueSportsPass=async()=>{throw new Error("unexpected offline scanner in form test")};export const apiGet=(url)=>url==="/entry-fees/inspection/access"?Promise.resolve({enabled:false}):globalThis.__formGet(url);export const apiPost=async(url,data)=>{if(url==="/registrations/on-site/fee-quote")return {status:"DISABLED"};if(globalThis.__formPost)return globalThis.__formPost(url,data);throw Object.assign(new Error("Сервер отклонил запись"),{status:400})};export const apiPostOnce=async()=>{throw new Error("unexpected commercial custody write in registration test")};export const apiPut=apiPost;export const apiPatch=apiPost;export const listData=v=>Array.isArray(v)?v:[];export const getSiteSettings=()=>apiGet("/site-settings/public");export const getPublicSiteSettings=()=>apiGet("/site-settings/public");'}));
   b.onLoad({filter:/use-vehicle-directory\.ts$/},()=>({loader:'ts',contents:'export const useVehicleDirectory=()=>({makes:["Lada"],modelsFor:()=>["Vesta"],loaded:true,error:""});'}));
  }}]});
  const React=await import('react'),{act}=React,{createRoot}=await import('react-dom/client');
  const {InspectionRegistrationModal,InspectionDetailPage,ConfigurationEditor,ResultEditor}=await import(pathToFileURL(outfile).href);
  let root;
  const button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes(text));
  const click=async el=>{assert.ok(el);await act(async()=>el.click())};
  const input=async(el,value)=>{assert.ok(el);await act(async()=>{Object.getOwnPropertyDescriptor(el.tagName==='SELECT'?window.HTMLSelectElement.prototype:window.HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new window.Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))})};
  const mount=async component=>{root=createRoot(document.getElementById('root'));await act(async()=>root.render(component))};
  const unmount=async()=>act(async()=>root.unmount());
  const awaitFeeQuote=async()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,240))});
  const Select=({value,options,onChange,ariaLabel})=>React.createElement('select',{'aria-label':ariaLabel,value,onChange:e=>onChange(e.target.value)},React.createElement('option',{value:''},'Выберите'),...options.map(o=>React.createElement('option',{key:o.id,value:o.id},o.label)));
  const walkIn=()=>React.createElement(InspectionRegistrationModal,{stageId:'stage',actorId:'admin',onClose(){},onSaved:async()=>{},SearchableSelect:Select,displayCarName:()=>'',LoadingPage:()=>null,enumLabel:String});
  await t.test('empty and cleared search hide all participants',async()=>{
   await mount(walkIn());try{
    assert.equal(document.querySelectorAll('.registration-profile-choice').length,0);
    assert.equal(button('Показать все профили'),undefined);
    await input(document.querySelector('.registration-profile-search input'),'тест');
    assert.equal(document.querySelectorAll('.registration-profile-choice').length,1);
    await input(document.querySelector('.registration-profile-search input'),'   ');
    assert.equal(document.querySelectorAll('.registration-profile-choice').length,0);
   }finally{await unmount()}
  });
  await t.test('express text intake fills the real form without granting consent or creating a duplicate',async()=>{
   await mount(walkIn());try{
    assert.equal(document.querySelector('.quick-intake input[type="checkbox"]'),null,'voice requires a record click, not a second checkbox');
    const textarea=document.querySelector('.quick-intake-text textarea');
    const type=async text=>{await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(textarea,text);textarea.dispatchEvent(new window.Event('input',{bubbles:true}))})};
    await type('Иванов Иван Сергеевич Lada Vesta а один семь восемь бэя девяносто три');
    assert.match(document.querySelector('.quick-intake-preview').textContent,/Иванов Иван Сергеевич/);
    assert.match(document.querySelector('.quick-intake-preview').textContent,/Lada Vesta/);
    assert.equal(button('Заполнить поля').disabled,false);
    const plateEdit=document.querySelector('[aria-label="Уточнить распознанный госномер"]');
    assert.equal(plateEdit.value,'А178??93');
    await input(plateEdit,'A178BE93');
    await click(button('Заполнить поля'));
    const partial=document.querySelector('[aria-label="Создание нового участника на въезде"]');
    assert.equal(partial.querySelector('[autocomplete="family-name"]').value,'Иванов');
    assert.equal(partial.querySelector('input[placeholder="А001УР01"]').value,'А178ВЕ93');
    assert.equal(button('Создать профиль и автомобиль').disabled,true);
    await type('Иванов Иван Сергеевич Lada Vesta А123ВЕ93');
    await click(button('Заполнить поля'));
    const form=document.querySelector('[aria-label="Создание нового участника на въезде"]');
    assert.equal(form.querySelector('[autocomplete="family-name"]').value,'Иванов');
    assert.equal(form.querySelector('[autocomplete="given-name"]').value,'Иван');
    assert.equal(form.querySelector('[aria-label="Марка автомобиля"]').value,'Lada');
    assert.equal(form.querySelector('[aria-label="Модель автомобиля"]').value,'Vesta');
    assert.equal(form.querySelector('input[placeholder="А001УР01"]').value,'А123ВЕ93');
    assert.ok([...document.querySelectorAll('.consent-option input')].every(c=>!c.checked));
    assert.equal(button('Создать профиль и автомобиль').disabled,true);
    for(const box of document.querySelectorAll('.consent-option input'))await click(box);
    assert.ok([...document.querySelectorAll('.consent-option input')].every(c=>c.checked));
    await type('Тестовый Участник Lada Vesta А123ВЕ93');await click(button('Заполнить поля'));
    assert.ok([...document.querySelectorAll('.consent-option input')].every(c=>!c.checked),'new dictated identity must not inherit previous participant consent');
    assert.equal(document.querySelector('[aria-label="Создание нового участника на въезде"]'),null);
    assert.equal(document.querySelectorAll('.registration-profile-choice').length,1);
   }finally{await unmount()}
  });
  await t.test('voice fills actual fields immediately and retries only a requested field',async()=>{
   let transcript='Иванов Иван Сергеевич Lada Vesta А123ВЕ93',port=null;
   const track={stop(){},addEventListener(){}};
   const node=()=>({connect(){},disconnect(){}});
   class AudioContextMock{
    sampleRate=16000;state='running';destination={};audioWorklet={addModule:async()=>{}};
    resume=async()=>{};close=async()=>{this.state='closed'};
    createMediaStreamSource=()=>node();createGain=()=>({...node(),gain:{value:1}});
   }
   class WorkletMock{
    constructor(){this.port={onmessage:null,close(){}};port=this.port}
    connect(){}disconnect(){}
   }
   const descriptors=new Map();
   const set=(obj,key,value)=>{const old=Object.getOwnPropertyDescriptor(obj,key);descriptors.set([obj,key],old);Object.defineProperty(obj,key,{configurable:true,writable:true,value})};
   set(window,'isSecureContext',true);set(window,'AudioContext',AudioContextMock);set(window,'AudioWorkletNode',WorkletMock);
   set(window.navigator,'mediaDevices',{getUserMedia:async()=>({getTracks:()=>[track],getAudioTracks:()=>[track]})});
   set(globalThis,'navigator',window.navigator);set(globalThis,'AudioContext',AudioContextMock);set(globalThis,'AudioWorkletNode',WorkletMock);
   globalThis.__formPost=async(url,data)=>{
    if(url.endsWith('/prepare'))return {state:'ready'};
    assert.equal(url,'/registrations/on-site/voice');assert.equal(data.consent,true);
    return {text:transcript};
   };
   const record=async action=>{
    await click(action);
    assert.ok(port?.onmessage,'microphone should be recording');
    await act(async()=>port.onmessage({data:new Float32Array(16000).fill(0.1)}));
    await click(button('Завершить запись'));
   };
   await mount(walkIn());
   try{
    await record(button('Начать запись'));
    const form=document.querySelector('[aria-label="Создание нового участника на въезде"]');
    assert.ok(form);
    assert.equal(form.querySelector('[autocomplete="family-name"]').value,'Иванов');
    assert.equal(form.querySelector('input[placeholder="А001УР01"]').value,'А123ВЕ93');
    assert.equal(button('Заполнить поля'),undefined);
    assert.ok([...document.querySelectorAll('.consent-option input')].every(c=>!c.checked));
    transcript='А185ТС93';
    await record([...document.querySelectorAll('.quick-intake-field-actions button')].find(el=>el.textContent==='Номер'));
    assert.equal(form.querySelector('input[placeholder="А001УР01"]').value,'А185ТС93');
    assert.equal(form.querySelector('[autocomplete="family-name"]').value,'Иванов');
    assert.equal(form.querySelector('[aria-label="Марка автомобиля"]').value,'Lada');
   }finally{
    await unmount();delete globalThis.__formPost;
    for(const [[obj,key],old] of descriptors){if(old)Object.defineProperty(obj,key,old);else delete obj[key]}
   }
  });
  await t.test('profile validation and API errors appear next to create button',async()=>{
   await mount(walkIn());try{
    await click(button('Новый участник на въезде'));
    const form=document.querySelector('[aria-label="Создание нового участника на въезде"]');
    await input(form.querySelector('[autocomplete="family-name"]'),'Тестовый');await input(form.querySelector('[autocomplete="given-name"]'),'Новичок');
    await input(form.querySelector('[aria-label="Марка автомобиля"]'),'Lada');await input(form.querySelector('[aria-label="Модель автомобиля"]'),'Vesta');
    const plate=form.querySelector('input[placeholder="А001УР01"]');await input(plate,'А001УР00');
    for(const box of document.querySelectorAll('.consent-option input'))await click(box);
    await click(button('Создать профиль и автомобиль'));
    assert.match(form.querySelector('[role="alert"]')?.textContent??'',/формат и регион/);
    await input(plate,'А001УР01');await click(button('Создать профиль и автомобиль'));
    assert.match(form.querySelector('[role="alert"]')?.textContent??'',/Сервер отклонил запись/);
    assert.equal(button('Создать профиль и автомобиль').disabled,false);
    await click(button('Назад к инспекциям'));
    assert.ok(document.querySelector('[aria-label="Выход из регистрации"]'));
    await click(button('Продолжить регистрацию'));
    assert.equal(form.querySelector('input[placeholder="А001УР01"]').value,'А001УР01');
   }finally{await unmount()}
  });
  await t.test('car and final registration failures stay with their submit actions',async()=>{
   await mount(walkIn());try{
    await input(document.querySelector('.registration-profile-search input'),'тест');
    await click(document.querySelector('.registration-profile-choice'));
    await click(button('Добавить автомобиль на въезде'));
    const form=document.querySelector('[aria-label="Новый автомобиль существующего участника"]');
    await input(form.querySelector('[aria-label="Марка автомобиля"]'),'Lada');await input(form.querySelector('[aria-label="Модель автомобиля"]'),'Vesta');
    await input(form.querySelector('input[placeholder="А001УР01"]'),'А001УР01');
    for(const box of document.querySelectorAll('.consent-option input'))await click(box);
    await click(button('Добавить автомобиль и продолжить'));
    assert.match(form.querySelector('[role="alert"]')?.textContent??'',/Сервер отклонил запись/);
    await click(button('Скрыть добавление автомобиля'));
    const carSelect=[...document.querySelectorAll('select')].find(el=>el.parentElement.textContent==='АвтомобильВыберитеLada · Vesta');
    assert.ok(carSelect);await input(carSelect,'car');
    await click(button('Продолжить'));await click(document.querySelector('#walk-in-classes input'));
    await awaitFeeQuote();assert.equal(button('Зарегистрировать и к инспекции').disabled,false);
    await click(button('Зарегистрировать и к инспекции'));
    assert.match(document.querySelector('.form-wizard-actions [role="alert"]')?.textContent??'',/Сервер отклонил запись/);
    assert.equal(document.querySelectorAll('[role="alert"]').length,1,'no stale error at another action');
   }finally{await unmount()}
  });
  await t.test('walk-in explicitly defers only missing equipment for the selected version',async()=>{
   const oldGet=globalThis.__formGet;
   globalThis.__formGet=async url=>{
    if(url.endsWith('/classes'))return [
     {classId:'sub',registrationEquipmentZone:'SUB',class:{id:'sub',name:'SPL Street',direction:{id:'spl',name:'SPL'}}},
     {classId:'front',registrationEquipmentZone:'FRONT',class:{id:'front',name:'BFSPL Gate',direction:{id:'bfs',name:'BFSPL'}}},
    ];
    if(url.includes('/cars'))return [{id:'car',brand:'Lada',model:'Vesta',configurations:[{name:'Первая',versions:[
     {id:'version-1',version:1,registrationEquipmentZones:['SUB']},{id:'version-2',version:2,registrationEquipmentZones:['SUB']},
    ]}]}];
    return oldGet(url);
   };
   let attempt;
   globalThis.__formPost=async(url,data)=>{assert.equal(url,'/registrations');attempt=data;return {id:'registered'}};
   await mount(walkIn());
   try{
    await input(document.querySelector('.registration-profile-search input'),'тест');
    await click(document.querySelector('.registration-profile-choice'));
    const car=[...document.querySelectorAll('select')].find(el=>el.parentElement.textContent==='АвтомобильВыберитеLada · Vesta');
    await input(car,'car');
    const config=[...document.querySelectorAll('select')].find(el=>el.querySelector('option[value="version-1"]'));
    await input(config,'version-1');
    for(const box of document.querySelectorAll('.consent-option input'))await click(box);
    await click(button('Продолжить'));
    const chosen=name=>[...document.querySelectorAll('label.walk-in-class-choice')].find(x=>x.textContent.includes(name)).querySelector('input');
    const defer=()=>document.querySelector('[aria-label="Оборудование для BFSPL Gate заполнить позже"]');
    await click(chosen('SPL Street'));await click(chosen('BFSPL Gate'));
    assert.equal(button('Зарегистрировать и к инспекции').disabled,true);
    await click(defer());
    await awaitFeeQuote();assert.equal(button('Зарегистрировать и к инспекции').disabled,false);
    await click(button('Изменить конфигурацию'));await input(config,'version-2');
    await click(button('Продолжить'));
    assert.equal(defer().checked,false,'changing the version clears the old acknowledgment');
    assert.equal(button('Зарегистрировать и к инспекции').disabled,true);
    await click(defer());await awaitFeeQuote();await click(button('Зарегистрировать и к инспекции'));
    assert.equal(attempt.configurationVersionId,'version-2');
    assert.deepEqual([...attempt.classIds].sort(),['front','sub']);
    assert.deepEqual(attempt.deferredEquipmentClassIds,['front']);
   }finally{await unmount();globalThis.__formGet=oldGet;delete globalThis.__formPost}
  });
  await t.test('inspection rejection error stays in the reason confirmation panel',async()=>{
   await mount(React.createElement(InspectionDetailPage,{registration:{id:'reg',stageId:'stage',classes:[],car:{id:'car'}},user:{id:'admin',role:'ADMIN'},readOnly:false,onBack(){},onSaved:async()=>{},go(){},displayCarName:()=>''}));try{
    await click(button('Не прошёл'));
    const textarea=document.querySelector('.inspection-confirm-box textarea');
    await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(textarea,'Тестовая причина');textarea.dispatchEvent(new window.Event('input',{bubbles:true}))});
    await click(button('Подтвердить: не прошёл'));
    assert.match(document.querySelector('.inspection-confirm-box [role="alert"]')?.textContent??'',/Сервер отклонил запись/);
   }finally{await unmount()}
  });
  await t.test('inspection reads an uncertain write without submitting it again',async()=>{
   const oldGet=globalThis.__formGet;
   let writes=0,reads=0,updated=0;
   globalThis.__formPost=async()=>{writes++;throw new Error('answer was lost')};
   globalThis.__formGet=async url=>{
    if(url!=='/inspections/registration/reg')return oldGet(url);
    if(++reads===1)throw new Error('network still down');
    return {id:'decision',status:'PASSED',checkedByUserId:'admin',notes:null};
   };
   await mount(React.createElement(InspectionDetailPage,{registration:{id:'reg',stageId:'stage',classes:[],car:{id:'car'}},user:{id:'admin',role:'ADMIN'},readOnly:false,onBack(){},onSaved:async()=>{updated++},go(){},displayCarName:()=>''}));try{
    await click(button('Подтвердить: прошёл'));
    assert.equal(button('Подтвердить: прошёл').disabled,true);
    await click(button('Сверить сохранение инспекции'));
    assert.equal(writes,1);
    assert.equal(reads,2);
    assert.equal(updated,1);
    assert.match(document.body.textContent,/Инспекция подтверждена сервером/);
   }finally{await unmount();globalThis.__formGet=oldGet;delete globalThis.__formPost}
  });
  await t.test('unconfirmed success is read back and a refreshed roster replaces the local decision',async()=>{
   const oldGet=globalThis.__formGet;
   let writes=0,reads=0;
   globalThis.__formPost=async()=>{writes++;return {success:true}};
   globalThis.__formGet=async url=>{
    if(url!=='/inspections/registration/reg')return oldGet(url);
    reads++;
    return {id:'decision',registrationId:'reg',status:'PASSED',checkedByUserId:'admin',notes:null};
   };
   function Fixture(){
    const [registration,setRegistration]=React.useState({id:'reg',stageId:'stage',classes:[],car:{id:'car'}});
    return React.createElement(InspectionDetailPage,{registration,user:{id:'admin',role:'ADMIN'},readOnly:false,onBack(){},
     onSaved:async()=>setRegistration({...registration,inspection:{id:'decision',status:'FAILED',checkedByUserId:'other',notes:'Свежая отметка'}}),
     go(){},displayCarName:()=>''});
   }
   await mount(React.createElement(Fixture));try{
    await click(button('Подтвердить: прошёл'));
    assert.equal(writes,1);
    assert.equal(reads,1);
    assert.match(document.body.textContent,/Допуск не пройден/);
    await click(button('Не прошёл'));
    assert.equal(document.querySelector('.inspection-confirm-box textarea').value,'Свежая отметка');
   }finally{await unmount();globalThis.__formGet=oldGet;delete globalThis.__formPost}
  });
  await t.test('judging editor displays server feedback beside confirmation',async()=>{
   await mount(React.createElement(ResultEditor,{value:{id:'result',registrationId:'reg',value:120},registrations:[],results:[],saving:false,protocolReady:true,error:'Ошибка записи измерения',onClose(){},onSubmit:async()=>{},displayCarName:()=>'',enumLabel:String}));try{
    assert.match(document.querySelector('.judging-submit [role="alert"]')?.textContent??'',/Ошибка записи измерения/);
   }finally{await unmount()}
  });
  await t.test('configuration API failure stays next to save button',async()=>{
   await mount(React.createElement(ConfigurationEditor,{carId:'car',configuration:{name:'Тест'},admin:true,onClose(){},onSaved:async()=>{},saveOverride:async()=>{throw new Error('Ошибка записи конфигурации')}}));try{
    await click(button('Проверить конфигурацию'));await click(button('Создать конфигурацию'));
    assert.match(document.querySelector('.config-editor-actions [role="alert"]')?.textContent??'',/Ошибка записи конфигурации/);
    assert.equal(button('Создать конфигурацию').disabled,false);
   }finally{await unmount()}
  });
 }finally{
  dom.window.close();delete globalThis.__formGet;
  for(const [key,d] of previous){if(d)Object.defineProperty(globalThis,key,d);else delete globalThis[key]}
  await rm(scratch,{recursive:true,force:true});
 }
});
