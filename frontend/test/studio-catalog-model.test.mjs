import {test} from 'node:test';
import assert from 'node:assert/strict';
import {studioCatalogMode,studioCatalogRoute,studioCatalogRequest,studioCataloguePage,studioCatalogCitiesRequest,parseStudioCatalog,parseStudioCities} from '../src/studios/studio-catalog-model.ts';
import {studioBrowsePath} from '../src/studios/studio-model.ts';
const id='studio-12345678-9abc-4def-8123-456789abcdef',workId='44f33333-aaaa-4bbb-8ccc-ddddeeeeeeee';
const photo='11f33333-aaaa-4bbb-8ccc-ddddeeeeeeee';
const item=(name='Контур',key=id)=>({id:key,name,tier:'STUDIO',studioPlacement:'USD_PRO',isPublished:true,isActive:true,studioProfile:{city:'Тюмень',verifiedOn:'2026-12-24',services:['Настройка DSP'],contactUrl:'https://example.test/contact',works:[{id:workId,title:'Установка',photos:[{id:photo}]}]}});
const route={kind:'list',city:'',q:'',page:0};
const list=(items=[item()],total=items.length,page=0)=>({protocol:1,enabled:true,page,pageSize:24,total,items,previousPage:page>0?Math.min(page-1,Math.max(0,Math.ceil(total/24)-1)):null,nextPage:page<Math.ceil(total/24)-1?page+1:null,cities:['Тюмень'],citiesTotal:1,nextCityPage:null});
test('new marker is explicit; only a valid older compact payload permits legacy fallback',()=>{
 const old={settings:{features:{usdPro:true},partners:[]}};
 assert.equal(studioCatalogMode(old),'legacy');assert.equal(studioCatalogMode({...old,settings:{...old.settings,studioCatalog:{protocol:1}}}),'v1');assert.equal(studioCatalogMode({settings:{...old.settings,studioCatalog:{protocol:2}}}),'invalid');assert.equal(studioCatalogMode({settings:{studioCatalog:{protocol:1},partners:[]}}),'invalid');assert.equal(studioCatalogMode(undefined,true),'pending');assert.equal(studioCatalogMode({settings:{}}),'unknown');
});
test('page and filter paths are canonical; direct links request only exact studio/work, not a catalogue page',()=>{
 assert.equal(studioBrowsePath(' Тюмень ',' DSP ',9),'/usd-pro?view=studios&city=%D0%A2%D1%8E%D0%BC%D0%B5%D0%BD%D1%8C&q=DSP&page=9');
 assert.deepEqual(studioCatalogRoute('/usd-pro?view=studios&q=DSP&page=9'),{kind:'list',city:'',q:'DSP',page:9});
 assert.equal(studioCatalogRequest(studioCatalogRoute('/usd-pro?studio='+id+'&page=8&q=rare')),'/studios/public/'+id);
 assert.equal(studioCatalogRequest(studioCatalogRoute('/usd-pro/'+id+'/works/'+workId)),'/studios/public/'+id+'/works/'+workId);
 assert.equal(studioCatalogCitiesRequest(2,' ёлка '),'/studios/public/cities?page=2&q=%D1%91%D0%BB%D0%BA%D0%B0');
 for(const val of ['-1','1.2','01','NaN','999999999999999999999'])assert.equal(studioCataloguePage(val),0);
 assert.equal(studioCatalogRoute('/usd-pro?q='+('a'.repeat(101))),null);
 assert.equal(studioCatalogRoute('/usd-pro?studio='+('a'.repeat(160)))?.kind,'detail');assert.equal(studioCatalogRoute('/usd-pro?studio='+('a'.repeat(161))),null);assert.equal(studioCatalogRoute('/usd-pro?studio=..'),null);
});
test('catalogue is bounded, validates count/cursors, no duplicates, no drafts/full article bodies and explicit disabled',()=>{
 const rows=Array.from({length:24},(_,i)=>item('Студия '+i,'studio-'+i));
 const full=list(rows,241),parsed=parseStudioCatalog(full,route);assert.ok(parsed);assert.equal(parsed.partners.length,24);assert.equal(parsed.catalogue.total,241);assert.equal(parsed.catalogue.nextPage,1);assert.equal(parsed.catalogue.previousPage,null);
 const last=parseStudioCatalog(list([item()],241,10),{...route,page:10});assert.ok(last);assert.equal(last.catalogue.nextPage,null);assert.equal(last.catalogue.previousPage,9);
 assert.ok(parseStudioCatalog(list([],241,99),{...route,page:99}));
 for(const x of [{...full,protocol:2},{...full,enabled:undefined},{...full,page:1},{...full,total:2},{...full,nextPage:null},{...full,cities:[],citiesTotal:0,nextCityPage:null},{...full,items:[...rows,rows[0]]},{...full,items:[rows[0],...rows.slice(0,23)]},{...full,items:[{...rows[0],isPublished:false},...rows.slice(1)]},{...full,items:[{...rows[0],hiddenByOwner:true},...rows.slice(1)]},{...full,items:[{...rows[0],ownerHidden:true},...rows.slice(1)]},{...full,items:[{...rows[0],isActive:'true'},...rows.slice(1)]},{...full,cities:['Тюмень','Тюмень'],citiesTotal:2}])assert.equal(parseStudioCatalog(x,route),null);
 const leaked=item();leaked.studioProfile.works[0].articleBlocks=[{kind:'text',text:'full'}];assert.equal(parseStudioCatalog(list([leaked]),route),null);
 assert.equal(parseStudioCatalog({...list([],0),enabled:false,cities:[],citiesTotal:0},route).enabled,false);
 assert.equal(parseStudioCatalog({...full,enabled:false},route),null);
 assert.ok(parseStudioCatalog(list([{...item(),name:null,description:null}]),route));
 const regional=parseStudioCatalog({...list([item()]),cities:['Өфө','өфө'],citiesTotal:2},route);assert.deepEqual(regional.catalogue.cities,['Өфө','өфө']);
});
test('exact direct studio/project response cannot be replaced by another or expose other work IDs',()=>{
 const target={kind:'detail',id},work={kind:'work',id,workId};
 assert.ok(parseStudioCatalog({protocol:1,enabled:true,item:item()},target));assert.ok(parseStudioCatalog({protocol:1,enabled:true,item:item()},work));
 assert.equal(parseStudioCatalog({protocol:1,enabled:true,item:item('Another','other-id')},target),null);
 assert.equal(parseStudioCatalog({protocol:1,enabled:false,item:item()},target),null);
 assert.deepEqual(parseStudioCatalog({protocol:1,enabled:true,item:null},target).partners,[]);
 const multiple=item();multiple.studioProfile.works.push({...multiple.studioProfile.works[0],id:'different'});assert.equal(parseStudioCatalog({protocol:1,enabled:true,item:multiple},work),null);
 const wrong=item();wrong.studioProfile.works[0].id='other-work';assert.equal(parseStudioCatalog({protocol:1,enabled:true,item:wrong},work),null);
});
test('city search is explicitly gated and bounded to 100 with exact server page links',()=>{
 const rows=Array.from({length:100},(_,i)=>'Город '+i),response={protocol:1,enabled:true,page:0,pageSize:100,total:142,items:rows,previousPage:null,nextPage:1};
 assert.equal(parseStudioCities(response,0).nextPage,1);assert.equal(parseStudioCities({...response,items:['Город'],total:142},0),null);assert.equal(parseStudioCities({...response,nextPage:2},0),null);assert.equal(parseStudioCities({...response,enabled:false},0),null);
 assert.deepEqual(parseStudioCities({protocol:1,enabled:true,page:1,pageSize:100,total:101,items:['Другой город'],previousPage:0,nextPage:null},1).items,['Другой город']);
 assert.deepEqual(parseStudioCities({protocol:1,enabled:true,page:0,pageSize:100,total:2,items:['Өфө','өфө'],previousPage:null,nextPage:null},0).items,['Өфө','өфө']);
});
