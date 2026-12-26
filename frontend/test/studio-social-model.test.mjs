import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canFollowStudio,parseStudioFeed,parseStudioFollow,parseStudioRegistryItem,parseStudioRegistryPage,parseStudioSocialStatus,studioFeedFilters,studioFeedPath,studioFeedRequest,studioFeedWorkPath} from '../src/studios/studio-social-model.ts';
const work={studioId:'studio-one',studioName:'Контур',city:'Тюмень',services:['Настройка DSP'],workId:'44f33333-aaaa-4bbb-8ccc-ddddeeeeeeee',routeKey:'44f33333-aaaa-4bbb-8ccc-ddddeeeeeeee',title:'Проект',coverPhotoId:null,excerpt:'Описание работы',publishedAt:null,likes:1,commentCount:0};
const page=(items,nextCursor=null)=>({protocol:1,enabled:true,items,nextCursor});
const registry={id:'studio-registry-one',name:'Контур',city:'Тюмень',description:'Мастера',isPublished:true,isActive:true,ownerHidden:false,revision:'a'.repeat(64)};
test('bounded and explicit feed responses, including an empty page with cursor',()=>{
 assert.deepEqual(parseStudioFeed(page([work]),false),page([work]));assert.deepEqual(parseStudioFeed(page([],'opaque-token'),false),page([],'opaque-token'));
 assert.equal(parseStudioFeed(page([{...work,routeKey:'../private'}]),false),null);
 const unusual={...work,studioId:'legacy-студия/Пермь %',likes:null,commentCount:null};
 assert.ok(parseStudioFeed(page([unusual]),false));assert.equal(studioFeedWorkPath(unusual),'');assert.equal(studioFeedWorkPath(work),'/usd-pro/studio-one/works/'+work.routeKey);
 assert.equal(parseStudioFeed(page([work,work]),false),null);assert.equal(parseStudioFeed({...page([work]),enabled:false},false),null);
 assert.equal(parseStudioFeed(page([{...work,liked:true}]),false),null);assert.equal(parseStudioFeed(page([work]),true),null);
 assert.ok(parseStudioFeed(page([{...work,liked:true,following:false}]),true));
 assert.ok(parseStudioFeed(page([{...work,workId:null,routeKey:'project-1',likes:null,commentCount:null,publishedAt:null,excerpt:'Первая строка\nВторая строка'}]),false));
 assert.equal(canFollowStudio('legacy-студия'),true);assert.equal(canFollowStudio('legacy/студия%'),true);assert.equal(canFollowStudio('..'),false);assert.equal(canFollowStudio('studio-one'),true);
 assert.equal(parseStudioFeed(page([{...work,likes:-1}]),false),null);
 assert.equal(parseStudioFeed(page([{...work,publishedAt:'invalid'}]),false),null);
 assert.equal(parseStudioFeed({...page([work]),protocol:2},false),null);
});
test('private filter never crosses into a public request; URLs preserve exact city/service',()=>{
 const filters={city:'Тюмень',q:'DSP & звук',service:'Настройка DSP',following:true};
 const path=studioFeedPath(filters);assert.deepEqual(studioFeedFilters(new URLSearchParams(path.split('?')[1])),filters);
 const publicUrl=studioFeedRequest(filters,false);assert.equal(new URL('https://localhost'+publicUrl).searchParams.has('following'),false);
 const privateUrl=studioFeedRequest(filters,true,'p/next');assert.equal(new URL('https://localhost'+privateUrl).searchParams.get('cursor'),'p/next');assert.match(privateUrl,/\/feed\/me\?/);
});
test('capability, follow and admin mutation receipts are strict',()=>{
 assert.equal(parseStudioSocialStatus({protocol:1,enabled:false}),false);assert.equal(parseStudioSocialStatus({protocol:2,enabled:true}),undefined);
 assert.deepEqual(parseStudioFollow({following:true,followers:20}),{following:true,followers:20});assert.equal(parseStudioFollow({following:1,followers:20}),null);
 assert.deepEqual(parseStudioRegistryItem(registry),registry);assert.equal(parseStudioRegistryItem({...registry,ownerHidden:undefined}),null);
 assert.deepEqual(parseStudioRegistryPage({enabled:true,items:[registry],page:7,hasMore:true},7),{enabled:true,items:[registry],page:7,hasMore:true});
 assert.equal(parseStudioRegistryPage({enabled:false,items:[registry],page:7,hasMore:false},7),null);
 assert.equal(parseStudioRegistryPage({enabled:true,items:[registry,registry],page:7,hasMore:false},7),null);
});
