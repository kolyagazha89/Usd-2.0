import {test} from 'node:test';
import assert from 'node:assert/strict';
import {forumDraftKey,readForumDraft,saveForumDraft,clearForumDraft,forumFilterParams,forumTagsInput} from '../src/wiki-forum/forum-draft.ts';
const memory=new Map();globalThis.sessionStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
const id='7e6f6204-a8af-4829-9db0-0302c2764837',reply='7e6f6204-a8af-4829-9db0-0302c2764838';
const document=[{kind:'paragraph',text:'Мой ответ'}];
test('account scoped draft and exact pending reply survive storage round trip, never retarget',()=>{
 const key=forumDraftKey('a','reply:thread'),draft={title:'',category:'',tags:'',blocks:document,requestKey:id,replyToId:reply,pending:{requestKey:id,document,replyToId:reply}};
 saveForumDraft(key,draft);assert.deepEqual(readForumDraft(key),draft);assert.equal(readForumDraft(forumDraftKey('b','reply:thread')),undefined);assert.equal(readForumDraft(forumDraftKey('a','reply:other')),undefined);
 saveForumDraft(key,{...draft,replyToId:undefined});assert.equal(readForumDraft(key),undefined);saveForumDraft(key,draft);clearForumDraft(key);assert.equal(readForumDraft(key),undefined);
});
test('private attachment never enters restored forum draft and malformed storage fails safely',()=>{
 const key=forumDraftKey('a','new');saveForumDraft(key,{title:'',category:'',tags:'',blocks:[{kind:'image',assetId:'private'}],requestKey:id});assert.equal(readForumDraft(key),undefined);sessionStorage.setItem(key,'not-json');assert.equal(readForumDraft(key),undefined);
});
test('invalid direct link filters normalize, valid status/order/page remain',()=>{
 assert.deepEqual(forumFilterParams(new URLSearchParams('fpage=100&filter=no&sort=wat&tag=%20&category=UP&q=%20hi%20')),{page:0,sort:'recent',filter:'all',category:'',tag:'',q:'hi'});
 assert.deepEqual(forumFilterParams(new URLSearchParams('fpage=3&filter=solved&sort=answers&tag=spl&category=install&q=box')),{page:3,sort:'answers',filter:'solved',category:'install',tag:'spl',q:'box'});
 assert.equal(forumTagsInput('DSP, dsp'),undefined);assert.equal(forumTagsInput('unsafe!'),undefined);assert.deepEqual(forumTagsInput('DSP, акустика'),['DSP','акустика']);
});
