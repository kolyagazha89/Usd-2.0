import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
 asStudioVisibilitySnapshot,canChangeStudioVisibility,isStudioPubliclyVisible,studioProfileDraftVisibilityRevision,
 studioVisibilityCaption,studioVisibilityState,updateHiddenStudioIds,withoutHiddenStudios,
} from '../src/studios/studio-owner-visibility-model.ts';
const visible={id:'a',revision:'r1',isActive:true,isPublished:true,ownerHidden:false,canManageStudioVisibility:true,name:'Точная настройка',description:'Original',profile:{services:['Настройка']}};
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
test('warm settings never leak the hidden studio from stale data or recreate a private row when shown',()=>{
 const id='hidden-a',hidden=updateHiddenStudioIds(new Set(),{id,visible:false});
 const partner={id,tier:'MAIN'},studio={id,tier:'STUDIO'},other={id:'keep',tier:'STUDIO'};
 assert.deepEqual(withoutHiddenStudios({partners:[partner,studio,other],news:['x']},hidden),{partners:[partner,other],news:['x']});
 const shown=updateHiddenStudioIds(hidden,{id,visible:true});
 const stale={partners:[partner,other]};
 assert.equal(withoutHiddenStudios(stale,shown),stale,'never add data that the public server has not returned');
});
