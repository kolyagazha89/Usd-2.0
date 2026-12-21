import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openWork,syncStudioProjectLink} from '../src/studios/studio-document-draft.ts';
import {studioWorkIncludesProjectLink} from '../src/studios/studio-model.ts';
import {writerPayload} from '../src/garage-journal/unified-journal-writer-model.ts';

const revision='a'.repeat(64),url='https://example.test/old-project',changedUrl='https://example.test/renamed-project';
const work={id:'02ac70f8-8846-4564-9ed0-9f737704d1a1',title:'Прежняя работа',url};
const paragraph={kind:'paragraph',text:'Текст владельца'};

test('opens an old URL-only work as an article without inventing text or changing IDs',()=>{
 const draft=openWork(work,revision);
 assert.equal(draft.workId,work.id);
 assert.equal(draft.title,work.title);
 assert.equal(draft.url,url);
 assert.deepEqual(writerPayload(draft).blocks,[{kind:'link',text:'Открыть проект',href:url}]);
 assert.deepEqual(openWork({...work,description:'Прежнее описание'},revision).blocks,[{kind:'paragraph',text:'Прежнее описание'}]);
 assert.deepEqual(openWork({...work,photos:[{id:'image-id'}]},revision).blocks,[{kind:'image',assetId:'image-id',alt:'',caption:'',cover:true}]);
 assert.deepEqual(openWork({...work,url:'http://example.test/old'},revision).blocks,[]);
 assert.deepEqual(openWork({...work,articleFormat:2,articleBlocks:[]},revision).blocks,[]);
 const storedBlocks=Object.freeze([]);
 assert.equal(openWork({...work,articleBlocks:storedBlocks},revision).blocks.length,1);
 assert.equal(storedBlocks.length,0);
 assert.equal(studioWorkIncludesProjectLink({articleBlocks:draft.blocks},url),true);
 assert.equal(studioWorkIncludesProjectLink({articleBlocks:draft.blocks},changedUrl),false);
});

test('synchronizes untouched generated link on preview and save without replacing authored content',()=>{
 const draft=openWork(work,revision);
 const changed={...draft,url:changedUrl,blocks:[...draft.blocks,{kind:'paragraph',text:''}]};
 const synchronized=syncStudioProjectLink(changed);
 assert.deepEqual(writerPayload(synchronized).blocks,[{kind:'link',text:'Открыть проект',href:changedUrl}]);
 assert.equal(draft.blocks[0].href,url);
 assert.equal(syncStudioProjectLink({...synchronized,url:'https://example.test/updated'}).blocks[0].href,'https://example.test/updated');
 const custom={...changed,blocks:[{...draft.blocks[0],text:'Авторская ссылка'}]};
 assert.equal(syncStudioProjectLink(custom),custom);
 const multiple={...changed,blocks:[...draft.blocks,paragraph]};
 assert.deepEqual(writerPayload(syncStudioProjectLink(multiple)).blocks,[
  {kind:'link',text:'Открыть проект',href:changedUrl},paragraph,
 ]);
 const image={kind:'image',assetId:'keep-photo',alt:'',caption:''};
 const cleared=syncStudioProjectLink({...multiple,url:'',blocks:[...multiple.blocks,image]});
 assert.deepEqual(cleared.blocks,[paragraph,image]);
 assert.equal(cleared.projectLinkSeed,undefined);
 const duplicated={...changed,blocks:[...draft.blocks,...draft.blocks]};
 assert.equal(syncStudioProjectLink(duplicated),duplicated);
 const reopened=openWork({...work,articleFormat:2,articleBlocks:[...draft.blocks,paragraph]},revision);
 assert.equal(syncStudioProjectLink({...reopened,url:changedUrl}).blocks[0].href,changedUrl);
 const invalid={...changed,url:'http://example.test/unsafe'};
 assert.equal(syncStudioProjectLink(invalid),invalid);
});
