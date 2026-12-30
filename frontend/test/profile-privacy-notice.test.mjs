import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalConsentDraft,effectivePublicationVisibility,isHiddenProfileForParticipant,readPrivacyNoticeVisibility,privacyNoticeRetryDelay} from '../src/participant/profile-privacy-model.ts';
import {emptyChoices} from '../src/participant/publication-consent-model.ts';
import {readFile} from 'node:fs/promises';

test('canonical consent status must be effective, exact linked and explicitly boolean',()=>{
 const actual={participantId:'linked',publicProfileEnabled:false};
 assert.equal(isHiddenProfileForParticipant('linked',actual),true);
 assert.equal(effectivePublicationVisibility('linked',{...actual,publicProfileEnabled:true}),true);
 for(const p of [null,{}, {participantId:'linked'}, {participantId:'other',publicProfileEnabled:false},{participantId:'linked',publicProfileEnabled:'false'},{participant:{id:'linked',isPublic:false}}]){
  assert.equal(isHiddenProfileForParticipant('linked',p),false);
  assert.equal(effectivePublicationVisibility('linked',p),undefined);
 }
 assert.equal(isHiddenProfileForParticipant(null,actual),false);
});

test('unrelated saves preserve old identity consent but never emit a reopen intent',()=>{
 const stored={...emptyChoices(),identity:true},hidden={enabled:false,stored};
 const other={...emptyChoices(),city:true};
 const draft=canonicalConsentDraft(hidden,other,'');
 assert.equal(draft.choices.identity,true);
 assert.equal(draft.choices.city,true);
 assert.equal(Object.hasOwn(draft,'identityVisibility'),false);
 const open=canonicalConsentDraft(hidden,{...other,identity:true},'');
 assert.equal(open.identityVisibility,true);assert.equal(open.choices.identity,true);
 assert.equal(canonicalConsentDraft(hidden,{...other,identity:true},'conditions'),null);
 const close=canonicalConsentDraft({enabled:true,stored},other,'');
 assert.equal(close.identityVisibility,false);assert.equal(close.choices.identity,false);
 const revoke=canonicalConsentDraft(hidden,emptyChoices(),'',true);
 assert.equal(revoke.identityVisibility,false);assert.ok(Object.values(revoke.choices).every(v=>!v));
 const restrictions=canonicalConsentDraft({enabled:true,stored},stored,'conditions');
 assert.equal(Object.hasOwn(restrictions,'identityVisibility'),false);assert.equal(restrictions.choices.identity,true);
});

test('only Consent owns profile opening/closing and fresh effective notice goes there',async()=>{
 const [app,notice,staff,style,install,consent]=await Promise.all(['../src/App.tsx','../src/participant/ProfilePrivacyNotice.tsx','../src/StaffPortal.tsx','../src/participant/profile-privacy-notice.css','../src/pwa/PwaInstallHint.tsx','../src/participant/ParticipantPublicationPreferences.tsx'].map(p=>readFile(new URL(p,import.meta.url),'utf8')));
 assert.match(app,/lazy\(\(\)=>import\('\.\/participant\/ProfilePrivacyNotice'\)\)/);
 assert.match(app,/useMemo<PrivacyNoticeSession\|null>/);
 assert.match(notice,/session\.read\?\?=readPrivacyNoticeVisibility\(session\.participantId,\(\)=>apiGet<unknown>\('\/participants\/me\/publication-consent'\)\)/);
 assert.match(notice,/session\.shown=true;setPhase\(visibility===false\?'visible':'done'\)/);
 assert.match(notice,/SETTINGS='\/participant\?tab=profile&section=consents'/);
 assert.match(notice,/DURATION=5000/);
 assert.match(style,/usd-privacy-count 5s linear/);
 assert.match(style,/prefers-reduced-motion:reduce/);
 const personal=staff.slice(staff.indexOf('const saveProfile='),staff.indexOf('const registrationBlockForStage='));
 assert.match(personal,/apiPatch\('\/participants\/me'/);
 assert.doesNotMatch(personal,/isPublic:/);
 assert.doesNotMatch(staff,/Показывать профиль в публичной части USD/);
 assert.match(staff,/ParticipantPublicationPreferences key=\{'publication-consent:'\+participant.id\} participantId=\{user.participantId\}/);
 assert.match(consent,/identity:next.enabled/);
 assert.match(consent,/canonicalConsentDraft\(baseline,next,restrictions,revokeAll\)/);
 assert.match(consent,/if\(!await freshBaseline\(baseline\)\)return;/);
 assert.match(consent,/expectedVersion:expected.version/);
 assert.match(consent,/expectedPublicProfileEnabled:expected.enabled,expectedRecordedAt:expected.recordedAt/);
 assert.match(consent,/status!==409\)throw e/);
 assert.match(consent,/window\.dispatchEvent\(new Event\('usd:participant-publication-changed'\)\)/);
 assert.match(install,/\.usd-profile-privacy-notice,dialog\[open\]/);
});

test('failed or mismatched visibility reads are unknown; retry budget is finite',async()=>{
 const linked={participantId:'linked',publicProfileEnabled:false};
 assert.equal(await readPrivacyNoticeVisibility('linked',async()=>linked),false);
 assert.equal(await readPrivacyNoticeVisibility('linked',async()=>({...linked,publicProfileEnabled:true})),true);
 assert.equal(await readPrivacyNoticeVisibility('linked',async()=>{throw new Error('Temporary outage')}),undefined);
 assert.equal(await readPrivacyNoticeVisibility('linked',async()=>({...linked,participantId:'other'})),undefined);
 assert.equal(await readPrivacyNoticeVisibility('linked',async()=>null),undefined);
 assert.deepEqual([0,1,2,3,4,5].map(privacyNoticeRetryDelay),[0,1000,3000,10000,null,null]);
});

test('privacy notice waits on failed read then displays the linked hidden profile after a bounded retry',async()=>{
 const {JSDOM}=await import('jsdom');
 const {build}=await import('esbuild');
 const {createRequire}=await import('node:module');
 const {fileURLToPath}=await import('node:url');
 const {createElement,act}=await import('react');
 const {createRoot}=await import('react-dom/client');
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/participant',pretendToBeVisual:true});
 const source=fileURLToPath(new URL('../src/participant/ProfilePrivacyNotice.tsx',import.meta.url));
 const globals={window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,
  MutationObserver:dom.window.MutationObserver,requestAnimationFrame:dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame:dom.window.cancelAnimationFrame.bind(dom.window),IS_REACT_ACT_ENVIRONMENT:true,__privacyRead:null};
 const previous=new Map(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 let root;
 try{
  for(const [key,value] of Object.entries(globals))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  let attempts=0;
  globalThis.__privacyRead=async path=>{
   assert.equal(path,'/participants/me/publication-consent');
   if(++attempts===1)throw new Error('Temporary service error');
   return {participantId:'linked',publicProfileEnabled:false};
  };
  const out=await build({entryPoints:[source],bundle:true,format:'cjs',platform:'node',jsx:'automatic',write:false,packages:'external',
   loader:{'.css':'empty'},plugins:[{name:'mock-privacy-api',setup(b){b.onLoad({filter:/[\\/]api\.ts$/},()=>({loader:'ts',contents:'export const apiGet=(path)=>globalThis.__privacyRead(path);'}));}}]});
  const mod={exports:{}};
  new Function('module','exports','require',out.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url));
  const Notice=mod.exports.default,session={participantId:'linked',shown:false,read:null};
  root=createRoot(document.getElementById('root'));
  await act(async()=>root.render(createElement(Notice,{session,member:true,go:()=>{}})));
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  await act(async()=>await wait(100));
  assert.equal(attempts,1);
  assert.equal(session.shown,false,'transient error may not consume the notice');
  assert.equal(document.querySelector('.usd-profile-privacy-notice'),null);
  await act(async()=>await wait(1250));
  assert.equal(attempts,2);
  assert.equal(session.shown,true);
  assert.match(document.querySelector('.usd-profile-privacy-notice')?.textContent??'',/Ваш профиль скрыт/);
  await act(async()=>await wait(80));
  assert.equal(attempts,2,'a valid verdict must not issue another read');
 }finally{
  if(root)await (await import('react')).act(async()=>root.unmount());
  dom.window.close();
  for(const [key,descriptor] of previous){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
 }
});
