import {test} from 'node:test';
import assert from 'node:assert/strict';
import {studioSaveReceipt,verifiedStudioVisibilityReceipt} from '../src/studios/studio-save-receipt.ts';
const id='studio-1',uuid='8bbd41f3-0676-46bc-95f1-acd4733838aa',revision='a'.repeat(64),next='b'.repeat(64);
const blocks=[{kind:'paragraph',text:'Звук',runs:[{bold:true,text:'Звук'}]},{kind:'image',assetId:'uploaded',caption:' Фото ',alt:' Кабель ',cover:true}];
const draft={workId:uuid,revision,title:' Проект ',url:'https://demo.test',blocks};
const work={id:uuid,description:'Звук',photos:[{id:'uploaded',caption:'Фото'}],articleFormat:2,title:'Проект',url:'https://demo.test/',articleBlocks:[{text:'Звук',kind:'paragraph',runs:[{text:'Звук',bold:true}]},{kind:'image',assetId:'uploaded',alt:'Кабель',caption:'Фото',cover:true}]};
const profile={city:'Тюмень',contactUrl:'https://demo.test/',verifiedOn:'2026-01-01',services:['Настройка']};
const card={id,ownerHidden:false,archivedWorks:[],name:'Студия',description:'',canComposeStudioWork:true,revision:next,isActive:true,isPublished:true,profile:{...profile,works:[work]}};
test('acknowledges the same work, canonical link, text, inline marks and photo metadata despite JSON key order',()=>{
 assert.equal(studioSaveReceipt(card,id,draft),'confirmed');
});
test('does not acknowledge another work, version, order, formatting, image or publication link',()=>{
 for(const patch of [{id:'another'},{articleFormat:undefined},{title:'Другое'},{url:'https://other.test/'},{articleBlocks:[...work.articleBlocks].reverse()},{articleBlocks:[{kind:'paragraph',text:'Звук'},work.articleBlocks[1]]},{articleBlocks:[work.articleBlocks[0],{...work.articleBlocks[1],cover:false}]},{articleBlocks:[work.articleBlocks[0],{...work.articleBlocks[1],assetId:'other'}]}]){
  const partial=('articleFormat' in patch)||patch.articleBlocks?.some(b=>b.kind==='image'&&(b.assetId!=='uploaded'||b.cover===false));
  assert.equal(studioSaveReceipt({...card,profile:{...profile,works:[{...work,...patch}]}},id,draft),partial?'unknown':'conflict');
 }
});
test('distinguishes an unchanged base from a changed portfolio and malformed or unauthorized reads',()=>{
 assert.equal(studioSaveReceipt({...card,revision,profile:{...profile,works:[]}},id,draft),'unchanged');
 for(const change of [null,{},[],{...card,id:'wrong'},{...card,revision:'bad'},{...card,canComposeStudioWork:false},{...card,profile:null},{...card,profile:{...profile}},{...card,profile:{...profile,works:null}},{...card,profile:{works:[]}},{...card,profile:{...profile,works:'bad'}},{...card,profile:{...profile,works:[{}]}}])assert.equal(studioSaveReceipt(change,id,draft),'unknown');
 assert.equal(studioSaveReceipt({...card,profile:{...profile,works:[]}},id,draft),'conflict');
});
test('accounts for exactly the normalizations allowed by the article writer, including link marks',()=>{
 const mixed={...draft,blocks:[{kind:'link',text:'  Сайт  ',href:'https://demo.test'},{kind:'paragraph',text:'Ссылка',runs:[{href:'https://demo.test',text:'Ссылка'}]}]};
 const articleBlocks=[{kind:'link',text:'Сайт',href:'https://demo.test/'},{kind:'paragraph',text:'Ссылка',runs:[{href:'https://demo.test/',text:'Ссылка'}]}];
 assert.equal(studioSaveReceipt({...card,profile:{...profile,works:[{...work,photos:[],articleBlocks}]}},id,mixed),'confirmed');
 assert.equal(studioSaveReceipt({...card,profile:{...profile,works:[{...work,photos:[],articleBlocks:[articleBlocks[0],{...articleBlocks[1],runs:[{href:'https://bad.test/',text:'Ссылка'}]}]}]}},id,mixed),'conflict');
});
test('a lost acknowledgement survives reload only in its original owner/work slot',async()=>{
 const {readWorkRecovery,studioDraftKey}=await import('../src/studios/studio-document-draft.ts');
 const key=studioDraftKey('owner',id,uuid),other=studioDraftKey('other',id,uuid);
 const map=new Map([[key,JSON.stringify({...draft,pendingSave:'edit'})]]);
 const prior=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
 Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{getItem:k=>map.get(k)??null}});
 try{
  assert.equal(readWorkRecovery(key,uuid)?.pendingSave,'edit');
  assert.equal(readWorkRecovery(other,uuid),null);
  assert.equal(readWorkRecovery(key,'other-work'),null);
  map.set(key,JSON.stringify({...draft,pendingSave:true}));assert.equal(readWorkRecovery(key,uuid),null);
 }finally{if(prior)Object.defineProperty(globalThis,'sessionStorage',prior);else delete globalThis.sessionStorage}
});
test('compares server-merged equivalent link runs but never drops a change in emphasis',()=>{
 const mixed={...draft,blocks:[{kind:'paragraph',text:'АБВ',runs:[{href:'https://demo.test',text:'А'},{href:'https://demo.test/',text:'Б'},{italic:true,href:'https://demo.test/',text:'В'}]}]};
 const runs=[{href:'https://demo.test/',text:'АБ'},{italic:true,href:'https://demo.test/',text:'В'}];
 const inCard=r=>({...card,profile:{...profile,works:[{...work,photos:[],articleBlocks:[{kind:'paragraph',text:'АБВ',runs:r}]}]}});
 assert.equal(studioSaveReceipt(inCard(runs),id,mixed),'confirmed');
 assert.equal(studioSaveReceipt(inCard([{href:'https://demo.test/',text:'АБВ'}]),id,mixed),'conflict');
});

test('partial works, missing visibility and unknown media projections cannot open a destructive version comparison',()=>{
 for(const bad of [{id:uuid,title:draft.title},{id:uuid,title:draft.title,url:'https://demo.test/'},{...work,articleBlocks:null},{...work,articleBlocks:[{kind:'future',text:'not readable'}]},
  {...work,photos:[]},{...work,articleBlocks:[]},{...work,articleBlocks:[{kind:'paragraph',text:'A',runs:[{text:'B'}]}]},
  {...work,photos:[{id:'wrong',caption:'Фото'}]}]){
  assert.equal(studioSaveReceipt({...card,profile:{...profile,works:[bad]}},id,draft),'unknown');
 }
 assert.equal(studioSaveReceipt({...card,ownerHidden:undefined},id,draft),'unknown');
});

test('visibility acknowledgment cannot replace immutable portfolio, profile, moderation flags or archive',()=>{
 const base={...card,revision,ownerVisibilityVersion:5,archivedWorks:[{id:'archived',title:'Архив'}]};
 const good={...base,revision:next,ownerHidden:true,ownerVisibilityVersion:6};
 assert.equal(verifiedStudioVisibilityReceipt(good,base,id,true),true);
 assert.equal(verifiedStudioVisibilityReceipt({...good,archivedWorks:undefined},base,id,true),true,'server PATCH may omit the separate archive');
 assert.equal(verifiedStudioVisibilityReceipt({...good,profile:{works:[work],...profile}},base,id,true),true,'JSON property ordering is not a content change');
 for(const patch of [{profile:{...profile,works:[]}},{profile:{...profile,works:[{...work,title:'Другое'}]}},
  {profile:{...profile,works:[work],city:'Другой город'}},{name:'Другое название'},{description:'Другое описание'},
  {isPublished:false},{isActive:false},{archivedWorks:[]},{ownerVisibilityVersion:5},{ownerVisibilityVersion:7},
  {ownerHidden:false},{revision}])assert.equal(verifiedStudioVisibilityReceipt({...good,...patch},base,id,true),false);
});

test('logo receipt cannot truncate an unrelated portfolio, archive, capability or visibility',async()=>{
 const {verifiedStudioLogoReceipt,isStudioLogoId}=await import('../src/studios/studio-save-receipt.ts');
 const base={...card,revision,canManageStudioLogo:true,archivedWorks:[{id:'archived',title:'Архив'}]};
 const applied={...base,revision:next,profile:{...base.profile,logoPhotoId:uuid}};
 assert.ok(isStudioLogoId(uuid));assert.equal(isStudioLogoId('../private'),false);
 assert.ok(verifiedStudioLogoReceipt(applied,base,uuid));
 for(const mismatch of [{id:'another'},{ownerHidden:true},{revision},{canManageStudioLogo:false},{photoUrl:'https://demo.test/other'},
  {archivedWorks:[]},{profile:{...applied.profile,works:[]}},{profile:{...applied.profile,services:['Другая услуга']}}]){
  assert.equal(verifiedStudioLogoReceipt({...applied,...mismatch},base,uuid),false);
 }
 assert.equal(verifiedStudioLogoReceipt(applied,base,null),false);
 const cleared={...applied,revision:'c'.repeat(64),profile:{...base.profile}};
 assert.ok(verifiedStudioLogoReceipt(cleared,applied,null));
});


test('profile receipt confirms only the requested text/services, never a changed identity or shortened portfolio',async()=>{
 const {verifiedStudioProfileReceipt,studioProfileMatches}=await import('../src/studios/studio-save-receipt.ts');
 const base={...card,revision,canManageStudioLogo:true,canManageStudioVisibility:true,ownerVisibilityVersion:5,
  photoUrl:'https://demo.test/logo',archivedWorks:[{id:'archived',title:'Архив'}]};
 const intent={description:'Новое описание',services:['Установка','Настройка']};
 const applied={...base,revision:next,description:intent.description,profile:{...base.profile,services:intent.services}};
 assert.ok(verifiedStudioProfileReceipt(applied,base,intent));
 assert.ok(verifiedStudioProfileReceipt({...applied,archivedWorks:undefined},base,intent),'PATCH may omit the separate archive');
 assert.equal(studioProfileMatches(applied,intent),true);
 assert.equal(studioProfileMatches({...applied,description:'Другое'},intent),false);
 for(const mismatch of [{id:'another'},{ownerHidden:true},{revision},{description:'Другое'},{canManageStudioLogo:false},{photoUrl:'https://demo.test/other'},
  {archivedWorks:[]},{profile:{...applied.profile,works:[]}},{profile:{...applied.profile,logoPhotoId:uuid}},{profile:{...applied.profile,services:['Другая услуга']}}])
  assert.equal(verifiedStudioProfileReceipt({...applied,...mismatch},base,intent),false);
 assert.ok(verifiedStudioProfileReceipt(base,base,{description:base.description,services:base.profile.services}),'normalized input may be a no-op');
});


test('lost profile reply may be followed by an independent edit of fields the owner never changed',async()=>{
 const {studioProfileAttempt,studioProfileEditsMatch}=await import('../src/studios/studio-save-receipt.ts');
 const attempt=studioProfileAttempt(card,{description:'Мой текст',services:card.profile.services});
 const fresh={...card,description:'Мой текст',profile:{...card.profile,services:['Из другой вкладки']}};
 assert.equal(studioProfileEditsMatch(fresh,attempt),true);
 assert.equal(studioProfileEditsMatch({...fresh,description:'Из другой вкладки'},attempt),false);
 const both=studioProfileAttempt(card,{description:'Мой текст',services:['Мои услуги']});
 assert.equal(studioProfileEditsMatch(fresh,both),false);
});

test('private persisted work remains verifiable when owner profile closes without permitting a new write',()=>{
 assert.equal(studioSaveReceipt({...card,canComposeStudioWork:false,ownerPublicProfile:false},id,draft),'confirmed');
 assert.equal(studioSaveReceipt({...card,canComposeStudioWork:false,ownerPublicProfile:true},id,draft),'unknown');
});
