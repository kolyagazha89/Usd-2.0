import test from 'node:test';
import assert from 'node:assert/strict';
import {wikiAdminTab,wikiAdminPath,legacyWikiNotificationPath} from '../src/admin/wiki-admin-route.ts';
import {editorialDraftKey,storeEditorialDraft,readEditorialDraft,readEditorialScopeDraft,clearEditorialScopeDraft} from '../src/admin/news-editor-recovery.ts';

test('administrative Wiki has only explicit local canonical tabs and backward-compatible aliases',()=>{
 assert.equal(wikiAdminPath(),'\/admin/wiki');
 assert.equal(wikiAdminTab('/admin/wiki'),'articles');
 assert.equal(wikiAdminTab('/admin/wiki?tab=moderation'),'moderation');
 assert.equal(wikiAdminTab('/admin/wiki?tab=forum'),'forum');
 assert.equal(wikiAdminTab('/admin/news?section=wiki'),'articles');
 assert.equal(wikiAdminTab('/admin/wiki-forum'),'forum');
 for(const route of ['/admin/news','/admin/news?section=all','/admin/news?section=wiki&section=news','/admin/wiki/other','/admin%2Fwiki','https://evil.invalid/admin/wiki','//admin/wiki','/news?feed=wiki']){
  assert.equal(wikiAdminTab(route),null,route);
 }
 assert.equal(wikiAdminTab('/admin/wiki?tab=https://evil.invalid'),'articles');
 assert.equal(wikiAdminTab('/admin/wiki?tab=moderation&tab=forum'),'articles');
 assert.equal(legacyWikiNotificationPath('WIKI_REVIEW','/admin/news?section=wiki'),'/admin/wiki?tab=moderation');
 assert.equal(legacyWikiNotificationPath('WIKI_FORUM_REPORT','/admin/wiki-forum'),'/admin/wiki?tab=forum');
 assert.equal(legacyWikiNotificationPath('WIKI_REVIEW','/admin/wiki?tab=moderation'),'/admin/wiki?tab=moderation');
 assert.equal(legacyWikiNotificationPath('WIKI_FORUM_REPORT','/admin/wiki?tab=forum'),'/admin/wiki?tab=forum');
 assert.equal(legacyWikiNotificationPath('WIKI_REVIEW','/admin/wiki?tab=forum'),null);
 assert.equal(legacyWikiNotificationPath('WIKI_REVIEW','https://evil.invalid'),null);
 assert.equal(legacyWikiNotificationPath('UNKNOWN','/admin/news?section=wiki'),null);
});
test('legacy editorial draft is migrated only to its matching scope; drafts stay account-isolated',()=>{
 const values=new Map();
 const previous=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
 Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)}});
 try{
  const wiki={editorialId:'wiki-1',title:'Текст БЗ',wiki:{topic:'BASICS',author:'Редакция',reviewedOn:'',sources:[]}};
  const news={editorialId:'news-1',title:'Новости'};
  assert.ok(storeEditorialDraft(editorialDraftKey('admin'),wiki,'baseline',true));
  assert.equal(readEditorialScopeDraft('admin','news'),null);
  assert.equal(readEditorialScopeDraft('another','wiki'),null);
  assert.equal(readEditorialDraft(editorialDraftKey('admin')).editing.title,wiki.title);
  const migrated=readEditorialScopeDraft('admin','wiki');
  assert.equal(migrated.editing.title,wiki.title);
  assert.equal(migrated.chooseFilesAgain,true);
  assert.equal(migrated.baseline,'baseline');
  assert.equal(readEditorialDraft(editorialDraftKey('admin')),null);
  assert.ok(storeEditorialDraft(editorialDraftKey('admin','news'),news,'',false));
  assert.equal(readEditorialScopeDraft('admin','wiki').editing.title,wiki.title);
  assert.equal(readEditorialScopeDraft('admin','news').editing.title,news.title);
  clearEditorialScopeDraft('admin','news');
  assert.equal(readEditorialScopeDraft('admin','wiki').editing.title,wiki.title);
  assert.equal(readEditorialScopeDraft('admin','news'),null);
  // A deliberately corrupted scope is not overwritten or discarded as another draft.
  assert.ok(storeEditorialDraft(editorialDraftKey('admin','news'),wiki,'',false));
  assert.equal(readEditorialScopeDraft('admin','news'),null);
  clearEditorialScopeDraft('admin','news');
  assert.equal(readEditorialDraft(editorialDraftKey('admin','news')).editing.title,wiki.title);
 }finally{if(previous)Object.defineProperty(globalThis,'sessionStorage',previous);else delete globalThis.sessionStorage}
});
test('when migration storage fails, preserve legacy draft and clear only on intentional matching discard',()=>{
 const values=new Map();let reject=false;
 const previous=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
 Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{getItem:key=>values.get(key)??null,setItem:(key,value)=>{if(reject)throw Error('quota');values.set(key,value)},removeItem:key=>values.delete(key)}});
 try{
  assert.ok(storeEditorialDraft(editorialDraftKey('admin'),{editorialId:'news-1',title:'Новости'},'baseline',false));
  reject=true;
  assert.equal(readEditorialScopeDraft('admin','news').editing.title,'Новости');
  assert.ok(readEditorialDraft(editorialDraftKey('admin')));
  clearEditorialScopeDraft('admin','wiki');
  assert.ok(readEditorialDraft(editorialDraftKey('admin')));
  clearEditorialScopeDraft('admin','news');
  assert.equal(readEditorialDraft(editorialDraftKey('admin')),null);
 }finally{if(previous)Object.defineProperty(globalThis,'sessionStorage',previous);else delete globalThis.sessionStorage}
});
