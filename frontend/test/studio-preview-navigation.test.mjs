import assert from 'node:assert/strict';
import {test} from 'node:test';
import {beginStudioPreview,finishStudioPreview,readStudioPreview,studioPreviewPath,studioPreviewSource} from '../src/studios/studio-preview-navigation.ts';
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
