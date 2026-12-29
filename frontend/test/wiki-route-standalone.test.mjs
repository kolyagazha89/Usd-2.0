import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalWikiPath} from '../src/wiki/wiki-route-model.ts';
import {publicHeaderNavigationItems,footerPublicNavigationGroups,mobileDockNavigationItems} from '../src/public/navigation-model.ts';
import {wikiCatalogPath} from '../src/wiki/wiki-model.ts';
import {wikiArticlePath,wikiAuthorPath,wikiForumPath} from '../src/wiki/wiki-contribution-model.ts';

test('canonical legacy Wiki routes preserve author, forum and filter deep links',()=>{
 const id='12345678-aaaa-4bbb-8ccc-123456789012';
 assert.equal(canonicalWikiPath('/news?feed=wiki'),'/wiki');
 assert.equal(canonicalWikiPath('/news?feed=wiki&view=write&article='+id),wikiAuthorPath(id));
 assert.equal(canonicalWikiPath('/news?feed=wiki&view=forum&thread='+id),wikiForumPath+'&thread='+id);
 assert.equal(canonicalWikiPath('/news/wiki-'+id+'?topic=BASICS'),wikiArticlePath(id)+'?topic=BASICS');
 assert.equal(canonicalWikiPath('/news?feed=garage&view=following'),'/news?feed=garage&view=following');
 assert.equal(wikiCatalogPath('INSTALLATION','кабель',2),'/wiki?'+new URLSearchParams({topic:'INSTALLATION',q:'кабель',wikiPage:'2'}));
});
test('feature gate adds a separate knowledge section without mutating saved menu or mobile dock',()=>{
 const navigation={items:[{id:'home',path:'/',label:'Главная',enabled:true,sortOrder:0},{id:'news',path:'/news',label:'Новости',enabled:true,sortOrder:1}]};
 const before=JSON.stringify(navigation),enabled={features:{wiki:true}},disabled={features:{wiki:false}};
 const visible=publicHeaderNavigationItems(navigation,enabled);assert.equal(visible.filter(([path])=>path==='/wiki').length,1);assert.equal(visible.find(([path])=>path==='/wiki')[1],'База знаний');
 assert.equal(footerPublicNavigationGroups(navigation,enabled).community.filter(([path])=>path==='/wiki').length,1);
 for(const access of [disabled,{}]){assert.ok(!publicHeaderNavigationItems(navigation,access).some(([path])=>path==='/wiki'));assert.ok(!footerPublicNavigationGroups(navigation,access).community.some(([path])=>path==='/wiki'));}
 assert.deepEqual(mobileDockNavigationItems(navigation,enabled),mobileDockNavigationItems(navigation,disabled));assert.equal(JSON.stringify(navigation),before);
});
