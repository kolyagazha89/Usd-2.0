import test from 'node:test';
import assert from 'node:assert/strict';
import {profilePrivacyDecision,changedProfileVisibility,isHiddenProfileForParticipant} from '../src/participant/profile-privacy-model.ts';
import {readFile} from 'node:fs/promises';

test('only explicit public-to-private switch of the linked profile needs confirmation',()=>{
 const actual={id:'linked',isPublic:true};
 assert.equal(profilePrivacyDecision('linked',actual,false),'confirm');
 assert.equal(profilePrivacyDecision('linked',{...actual,isPublic:false},false),'save');
 assert.equal(profilePrivacyDecision('linked',actual,true),'save');
 for(const p of [null,{}, {id:'linked'}, {id:'other',isPublic:true},{id:'linked',isPublic:'false'}])
  assert.equal(profilePrivacyDecision('linked',p,false),'unverified');
 assert.equal(profilePrivacyDecision(null,actual,false),'unverified');
});

test('unchanged visibility is omitted from PATCH to avoid overwriting a newer cross-tab choice',()=>{
 const publicProfile={id:'linked',isPublic:true},privateProfile={id:'linked',isPublic:false};
 assert.equal(changedProfileVisibility('linked',publicProfile,true),undefined);
 assert.equal(changedProfileVisibility('linked',privateProfile,false),undefined);
 assert.equal(changedProfileVisibility('linked',publicProfile,false),false);
 assert.equal(changedProfileVisibility('linked',privateProfile,true),true);
 assert.equal(changedProfileVisibility('other',publicProfile,false),undefined);
 assert.equal(profilePrivacyDecision('linked',{},true),'unverified');
});

test('entry reminder requires server-proven exact linked profile with explicit false flag',()=>{
 const actual={id:'linked',isPublic:false};
 assert.equal(isHiddenProfileForParticipant('linked',{participant:actual}),true);
 assert.equal(isHiddenProfileForParticipant('linked',{data:{participant:actual}}),true);
 for(const p of [null,{}, {id:'linked'}, {id:'other',isPublic:false},{id:'linked',isPublic:true},{id:'linked',isPublic:'false'}])
  assert.equal(isHiddenProfileForParticipant('linked',{participant:p}),false);
 assert.equal(isHiddenProfileForParticipant(null,{participant:actual}),false);
});

test('privacy notice remains a lazy entry surface, with one session claim and real settings route',async()=>{
 const [app,notice,staff,style,install]=await Promise.all(['../src/App.tsx','../src/participant/ProfilePrivacyNotice.tsx','../src/StaffPortal.tsx','../src/participant/profile-privacy-notice.css','../src/pwa/PwaInstallHint.tsx'].map(p=>readFile(new URL(p,import.meta.url),'utf8')));
 assert.match(app,/lazy\(\(\)=>import\('\.\/participant\/ProfilePrivacyNotice'\)\)/);
 assert.match(app,/useMemo<PrivacyNoticeSession\|null>/);
 assert.match(notice,/session\.read\?\?=apiGet<unknown>\('\/participants\/me'\)/);
 assert.match(notice,/session\.shown=true;setPhase\(hidden\?'visible':'done'\)/);
 assert.match(notice,/SETTINGS='\/participant\?tab=profile&section=personal'/);
 assert.match(notice,/DURATION=5000/);
 assert.match(style,/usd-privacy-count 5s linear/);
 assert.match(style,/prefers-reduced-motion:reduce/);
 assert.match(staff,/privacyDecision==='confirm'&&\!\(confirmed&&privacyConfirmation\)/);
 assert.match(staff,/if\(visibilityChange!==undefined\)window\.dispatchEvent\(new Event\('usd:participant-publication-changed'\)\)/);
 assert.match(staff,/visibilityChange!==undefined\?\{isPublic:visibilityChange\}:\{\}/);
 assert.match(install,/\.usd-profile-privacy-notice,dialog\[open\]/);
});
