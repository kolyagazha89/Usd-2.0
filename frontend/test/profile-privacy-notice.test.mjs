import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalConsentDraft,effectivePublicationVisibility,isHiddenProfileForParticipant} from '../src/participant/profile-privacy-model.ts';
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
 assert.match(notice,/session\.read\?\?=apiGet<unknown>\('\/participants\/me\/publication-consent'\)/);
 assert.match(notice,/session\.shown=true;setPhase\(hidden\?'visible':'done'\)/);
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
