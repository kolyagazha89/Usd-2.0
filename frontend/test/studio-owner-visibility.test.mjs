import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
 asStudioVisibilitySnapshot,canChangeStudioVisibility,isStudioPubliclyVisible,studioProfileDraftVisibilityRevision,
 studioVisibilityCaption,studioVisibilityState,updateStudioHideFloors,withoutHiddenStudios,
} from '../src/studios/studio-owner-visibility-model.ts';
const visible={id:'a',revision:'r1',isActive:true,isPublished:true,ownerHidden:false,ownerVisibilityVersion:0,canManageStudioVisibility:true,name:'Точная настройка',description:'Original',profile:{services:['Настройка']}};
test('administrative decisions have precedence; writer OFF does not imply publication',()=>{
 assert.equal(studioVisibilityState(visible),'visible');
 assert.equal(studioVisibilityCaption({...visible,ownerHidden:true}),'Карточка скрыта в кабинете');
 assert.equal(studioVisibilityState({...visible,isActive:false,ownerHidden:true}),'moderated');
 assert.equal(isStudioPubliclyVisible({...visible,isPublished:false,ownerHidden:false}),false);
 assert.equal(isStudioPubliclyVisible({...visible,ownerHidden:undefined}),true,'old API public semantics stay compatible');
 assert.equal(canChangeStudioVisibility({...visible,canManageStudioVisibility:undefined}),false);
 assert.equal(canChangeStudioVisibility({...visible,canManageStudioVisibility:false}),false);
 assert.equal(canChangeStudioVisibility({...visible,ownerHidden:undefined}),false);
 assert.equal(canChangeStudioVisibility(visible),true);
});
test('readback accepts only a complete known snapshot for the same studio',()=>{
 assert.equal(asStudioVisibilitySnapshot(visible,'a'),visible);
 assert.equal(asStudioVisibilitySnapshot(visible,'b'),null);
 assert.equal(asStudioVisibilitySnapshot({...visible,revision:''},'a'),null);
 assert.equal(asStudioVisibilitySnapshot({...visible,canManageStudioVisibility:false,revision:undefined},'a')?.ownerHidden,false);
 assert.equal(asStudioVisibilitySnapshot({...visible,ownerHidden:undefined},'a'),null);
 assert.equal(asStudioVisibilitySnapshot({...visible,profile:{}},'a'),null);
});
test('a visibility-only mutation does not poison a draft or bypass a concurrent profile-edit guard',()=>{
 const next={...visible,ownerHidden:true,revision:'r2'};
 assert.equal(studioProfileDraftVisibilityRevision(visible,next),'r2');
 assert.equal(studioProfileDraftVisibilityRevision(visible,next,'r1'),'r2');
 assert.equal(studioProfileDraftVisibilityRevision(visible,next,'r0'),'r0');
 assert.equal(studioProfileDraftVisibilityRevision(visible,{...next,description:'From another tab'}),'r1');
 assert.equal(studioProfileDraftVisibilityRevision(visible,{...next,profile:{services:['Шумоизоляция']}}),'r1');
});
test('a same-document hide blocks old or unproven rows, and a fresh restore from another browser wins',()=>{
 const id='hidden-a',floors=updateStudioHideFloors(new Map(),{id,visible:false,ownerHidden:true,version:3});
 const partner={id,tier:'MAIN'},studio={id,tier:'STUDIO'},other={id:'keep',tier:'STUDIO'};
 assert.deepEqual(withoutHiddenStudios({partners:[partner,studio,other],news:['x']},floors),{partners:[partner,other],news:['x']});
 for(const ownerVisibilityVersion of [undefined,0,2,3,'4',4.5,NaN])assert.deepEqual(
  withoutHiddenStudios({partners:[{...studio,ownerVisibilityVersion}]},floors,true).partners,[]);
 const restored={partners:[{...studio,ownerVisibilityVersion:4}]};
 assert.equal(withoutHiddenStudios(restored,floors,true),restored);
 assert.deepEqual(withoutHiddenStudios(restored,floors,false).partners,[],'cached readers cannot clear the hide');
 const applied=updateStudioHideFloors(floors,{id,visible:true,ownerHidden:false,version:4});
 assert.equal(applied,floors,'a local show does not purge the protection against older snapshots');
 assert.equal(updateStudioHideFloors(applied,{id,visible:false,ownerHidden:true,version:1}),floors,'late local events cannot lower the floor');
 assert.deepEqual(withoutHiddenStudios(restored,updateStudioHideFloors(floors,{id,visible:false,ownerHidden:true,version:5}),true).partners,[]);
 assert.equal(updateStudioHideFloors(floors,{id,visible:false,ownerHidden:false,version:7}),floors,'moderation is read from the public server, not a local override');
 const missing={partners:[partner,other]};
 assert.equal(withoutHiddenStudios(missing,applied,true),missing,'never materialize data missing on the public server');
});

test('closed participant profile hides approved studio until reopened without overriding moderation or an explicit hide',()=>{
 assert.equal(studioVisibilityState({...visible,ownerPublicProfile:false}),'profile-hidden');
 assert.equal(isStudioPubliclyVisible({...visible,ownerPublicProfile:false}),false);
 assert.equal(isStudioPubliclyVisible({...visible,ownerPublicProfile:true}),true);
 assert.equal(isStudioPubliclyVisible({...visible,ownerPublicProfile:true,ownerHidden:true}),false);
 assert.equal(isStudioPubliclyVisible({...visible,ownerPublicProfile:true,isActive:false}),false);
});
