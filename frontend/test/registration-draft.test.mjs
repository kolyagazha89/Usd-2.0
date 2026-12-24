import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRegistrationDraft,restoreDraftClasses} from '../src/participant/registration-draft.ts';
test('draft accepts only selections, not consent flags, and expires',()=>{
 const draft={carId:'car',configurationId:'version',classIds:['a','a','b'],savedAt:100,rulesAccepted:true,privacyConsent:true};
 assert.deepEqual(parseRegistrationDraft(JSON.stringify(draft),200),{carId:'car',configurationId:'version',classIds:['a','b'],savedAt:100});
 assert.equal(parseRegistrationDraft(JSON.stringify(draft),90000000),null);
 assert.equal(parseRegistrationDraft(JSON.stringify({...draft,classIds:[42]}),200),null);
});
test('restore only current eligible classes; preserve separate BassRace numbers',()=>{
 const c=(id,dir,isActive=true)=>({classId:id,class:{id,name:dir,direction:{name:dir}},isActive});
 const classes=[c('a','SPL'),c('b','SPL'),c('c','BFSPL',false),c('d','BDW SPL'),c('r1','BassRace'),c('r2','BassRace')];
 assert.deepEqual(restoreDraftClasses(['a','b','c','d','missing','r1','r2'],classes,item=>item.classId!=='d'),['a','r1','r2']);
});
