import assert from 'node:assert/strict';
import {test} from 'node:test';
import {beginStudioPreview,finishStudioPreview,readStudioPreview,studioPreviewPath,studioPreviewSource,restoreStudioProfileDraft} from '../src/studios/studio-preview-navigation.ts';
const account='test-author',source='/usd-pro?cabinet=1',target=studioPreviewPath('beta','second');
test('recognizes canonical and inherited cabinet bookmarks but never a public detail or arbitrary return',()=>{
 assert.equal(studioPreviewSource(source),source);
 assert.equal(studioPreviewSource('/partners?view=studios&cabinet=1'),'/partners?view=studios&cabinet=1');
 assert.equal(studioPreviewSource('/partners?cabinet=1'),'/usd-pro?view=studios&cabinet=1');
 assert.equal(studioPreviewSource('/usd-pro?cabinet=1&studio=alpha'),'/usd-pro?view=studios&cabinet=1');
});
test('retains both studio drafts past a long read, with only the target receiving scroll',t=>{
 const a={description:'first',services:'A',revision:'original-a'},b={description:'second',services:'B',revision:'original-b'};
 t.mock.method(Date,'now',()=>100);
 beginStudioPreview({account,author:'beta',source,target,scroll:530,drafts:new Map([['alpha',a],['beta',b]])});
 Date.now.mock.mockImplementation(()=>1_800_000);
 assert.ok(readStudioPreview(account));
 assert.deepEqual(finishStudioPreview(account,'beta',source),{target,scroll:530,draft:b});
 assert.deepEqual(finishStudioPreview(account,'alpha',source),{target,scroll:undefined,draft:a});
 assert.equal(readStudioPreview(account),undefined);
});
test('a different account cannot consume the prior account preview or stored draft',()=>{
 beginStudioPreview({account,author:'beta',source,target,scroll:530,drafts:new Map([['beta',{description:'private',services:'B'}]])});
 assert.equal(readStudioPreview('another'),undefined);
 assert.equal(finishStudioPreview(account,'beta',source),undefined);
});

test('preview restore retains only actual local edits and never resurrects untouched values',()=>{
 const current={description:'server new',services:'DSP; New service',revision:'new'};
 assert.deepEqual(restoreStudioProfileDraft({description:'local',services:'DSP',revision:'old',edited:{description:true,services:false}},current),
  {description:'local',services:'DSP; New service',requiresReview:false,uncertainLegacy:false});
 assert.deepEqual(restoreStudioProfileDraft({description:'server old',services:'Local services',revision:'old',edited:{description:false,services:true}},current),
  {description:'server new',services:'Local services',requiresReview:false,uncertainLegacy:false});
 assert.deepEqual(restoreStudioProfileDraft({description:'local',services:'Local services',revision:'old',edited:{description:true,services:true},requiresReview:true},current),
  {description:'local',services:'Local services',requiresReview:true,uncertainLegacy:false});
});
test('legacy preview drafts preserve both fields but require explicit review if the edit base is unknown',()=>{
 const current={description:'server',services:'new',revision:'now'};
 for(const draft of [{description:'local',services:'old',revision:'old'},{description:'local',services:'old'}])
  assert.deepEqual(restoreStudioProfileDraft(draft,current),{description:'local',services:'old',requiresReview:true,uncertainLegacy:true});
 assert.deepEqual(restoreStudioProfileDraft({description:'local',services:'new',revision:'now'},current),
  {description:'local',services:'new',requiresReview:false,uncertainLegacy:false});
 assert.equal(restoreStudioProfileDraft({description:'server',services:'new',revision:'old'},current).requiresReview,false,'no changed fields need no confirmation');
});
