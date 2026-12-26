import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseOwnerPortfolioPage,parseOwnerWork,parsePublicPortfolio,ownerPortfolioRequest,workRevision} from '../src/studios/studio-portfolio-protocol.ts';
import {parseStudioCatalog} from '../src/studios/studio-catalog-model.ts';
import {verifiedStudioCabinet,studioSaveReceipt,studioWorkMatchesDraft} from '../src/studios/studio-save-receipt.ts';
import {studioWorkLocation} from '../src/studios/studio-work-location.ts';
import {readWorkRecovery,studioDraftKey} from '../src/studios/studio-document-draft.ts';
const revision='a1111111-1111-4111-8111-111111111111',workRev='b2222222-2222-4222-8222-222222222222',id='c3333333-3333-4333-8333-333333333333';
const row={id,routeKey:'project-1',legacyAlias:'project-1',membership:'LISTED',position:'1000000',revision:workRev,title:'Моя работа',coverPhotoId:null,firstPublishedAt:null};
const work={id,title:row.title,description:'Статья',url:'https://example.test/work',articleFormat:2,articleBlocks:[{kind:'paragraph',text:'Статья'}],photos:[]};
const item={protocol:2,revision,item:{...row,work}},page={protocol:2,enabled:true,revision,items:[row],nextCursor:'opaque-token'};
const profile={city:'Тюмень',verifiedOn:'2026-12-24',services:['DSP'],contactUrl:'https://example.test/contact'};
const cabinet={id:'studio-one',name:'Студия',description:'Описание',canComposeStudioWork:true,canOrderStudioWorks:true,isPublished:true,isActive:true,ownerHidden:false,revision:'a'.repeat(64),profile,archivedWorks:[],portfolioProtocol:2};
test('protocol 2 page and exact work use stable UUID and revision, no aggregate array required',()=>{
 assert.equal(workRevision(revision),true);assert.equal(workRevision('a'.repeat(64)),false);
 assert.deepEqual(parseOwnerPortfolioPage(page,'LISTED'),page);assert.equal(parseOwnerPortfolioPage(page,'ARCHIVED'),null);
 assert.equal(parseOwnerPortfolioPage({...page,items:[row,row]},'LISTED'),null);
 assert.equal(parseOwnerPortfolioPage({...page,items:Array.from({length:25},(_,i)=>({...row,id:row.id.slice(0,-2)+i.toString(16).padStart(2,'0')}))},'LISTED'),null);
 assert.deepEqual(parseOwnerWork(item,id),item);assert.deepEqual(parseOwnerWork(item,'project-1'),item);assert.equal(parseOwnerWork(item,'project-2'),null);
 assert.equal(parseOwnerWork({...item,item:{...item.item,work:{...work,id:revision}}},id),null);
 const req=ownerPortfolioRequest('legacy/студия %','ARCHIVED','opaque/+?');assert.match(req,/legacy%2F/);assert.equal(new URL('https://localhost'+req).searchParams.get('cursor'),'opaque/+?');
});
test('mode marker cannot mix frozen aggregate; old write receipts fail closed after activation',()=>{
 assert.ok(verifiedStudioCabinet(cabinet,cabinet.id,true));assert.equal(verifiedStudioCabinet({...cabinet,profile:{...profile,works:[work]}},cabinet.id,true),false);
 assert.equal(verifiedStudioCabinet({...cabinet,portfolioProtocol:3},cabinet.id,true),false);
 const old={...cabinet,portfolioProtocol:undefined,profile:{...profile,works:[work]}};assert.ok(verifiedStudioCabinet(old,cabinet.id,true));
 assert.equal(studioSaveReceipt(cabinet,cabinet.id,{workId:id,revision,title:work.title,url:work.url,blocks:work.articleBlocks}), 'unknown');
 assert.equal(studioWorkLocation(cabinet,cabinet.id,id),undefined);
 assert.ok(studioWorkMatchesDraft(work,{workId:id,revision,title:work.title,url:work.url,blocks:work.articleBlocks}));
});
test('public detail explicit portfolio capability; bounded compact page keeps aliases and zero fake work links',()=>{
 const raw={protocol:1,enabled:true,item:{id:cabinet.id,name:'Студия',tier:'STUDIO',studioPlacement:'USD_PRO',isPublished:true,isActive:true,studioProfile:profile},portfolio:{protocol:1,pageSize:24}};
 const route={kind:'detail',id:cabinet.id};assert.deepEqual(parseStudioCatalog(raw,route)?.portfolio,{protocol:1,pageSize:24});assert.equal(parseStudioCatalog({...raw,item:{...raw.item,studioProfile:{...profile,works:[work]}}},route),null);
 const visible={id:'project-1',workId:id,title:row.title,description:'Краткая версия',photos:[],publishedAt:null};
 const result={protocol:1,enabled:true,relational:true,page:1,pageSize:24,total:25,previousPage:0,nextPage:null,items:[visible]};assert.deepEqual(parsePublicPortfolio(result,1),result);assert.equal(parsePublicPortfolio({...result,items:[{...visible,articleBlocks:[]}]},1),null);
});
test('protocol-2 uncertain request key and work revision persist separately from old drafts',()=>{
 const original=globalThis.sessionStorage;const values=new Map();globalThis.sessionStorage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
 try{const key=studioDraftKey('owner','studio-one',id,2);const draft={workId:id,portfolioProtocol:2,revision,workRevision:workRev,requestKey:id,pendingSave:'edit',membership:'LISTED',title:work.title,url:work.url,blocks:work.articleBlocks};values.set(key,JSON.stringify(draft));assert.deepEqual(readWorkRecovery(key,id),draft);values.set(key,JSON.stringify({...draft,requestKey:undefined}));assert.equal(readWorkRecovery(key,id),null);assert.notEqual(key,studioDraftKey('owner','studio-one',id))}finally{globalThis.sessionStorage=original}
});

test('unsupported historical archive entry is preserved but cannot be opened, published, or masquerade as readable work',()=>{
 const unsupported={...row,membership:'ARCHIVED',unsupported:true};const good={...unsupported,id:workRev,unsupported:undefined};const archive={...page,items:[unsupported,good]};
 assert.deepEqual(parseOwnerPortfolioPage(archive,'ARCHIVED'),archive);assert.equal(parseOwnerPortfolioPage({...page,items:[{...row,unsupported:true}]},'LISTED'),null);
 assert.equal(parseOwnerPortfolioPage({...page,items:[{...unsupported,coverPhotoId:'asset'}]},'ARCHIVED'),null);
 assert.equal(parseOwnerPortfolioPage({...page,items:[{...unsupported,unsupported:'true'}]},'ARCHIVED'),null);
 assert.equal(parseOwnerWork({...item,item:{...unsupported,work}},id),null);
});
