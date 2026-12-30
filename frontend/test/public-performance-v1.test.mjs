import test from 'node:test';
import assert from 'node:assert/strict';
import {publicPerformanceEnabled,readPublicPerformanceRoute,publicPerformanceHref,performancePagePath,parsePerformancePage,provenPerformanceTarget} from '../src/public/public-performance-v1-model.ts';
const scope='USD_BY',season='season-1',stage='stage-1';
const selection={kind:'RESULTS',seriesCode:scope,seasonId:season,stageId:stage,page:1};
const base={version:1,capability:'PUBLIC_CONSENTED_PERFORMANCE_PARTIAL_V1',readOnly:true,publicActivationAuthorized:false,registrationAuthorized:false,officialProtocol:false,complete:false,storedPlacementNotRecomputed:true,kind:'RESULTS',seriesCode:scope,seasonId:season,stageId:stage,pagination:{page:1,limit:50,hasMore:false,windowLimitReached:false}};
const score={classCode:'SPL-1',className:'Class One',directionName:'SPL',value:'150.500',unit:'DB',place:1,isBest:true,athlete:{firstName:'Synthetic',lastName:'Athlete'}};
test('exact independent build marker, explicit route and no RU fallback',()=>{
 assert.equal(publicPerformanceEnabled('ISOLATED_PUBLIC_CONSENTED_PERFORMANCE_READ_V1',false),true);
 assert.equal(publicPerformanceEnabled('true',false),false);assert.equal(publicPerformanceEnabled('ISOLATED_PUBLIC_CONSENTED_PERFORMANCE_READ_V1',true),false);
 const p=publicPerformanceHref('RESULTS',scope,season,stage);
 assert.equal(p,'/results?performance=regional&scope=USD_BY&seasonId=season-1&stageId=stage-1');
 assert.deepEqual(readPublicPerformanceRoute(p,true),{state:'ready',kind:'RESULTS',seriesCode:scope,seasonId:season,stageId:stage});
 assert.equal(readPublicPerformanceRoute(p,false).state,'unsupported');
 assert.equal(readPublicPerformanceRoute('/results?scope=USD_BY',true),null);
 assert.equal(readPublicPerformanceRoute('/results',true),null);
 for(const variant of ['/results?Performance=regional','/results?performance=regional&scope=RU','/results?performance=regional&scope=USD_BY&scope=KZ','/results?performance=regional&stageId=x','/results?performance=regional&scope=USD_BY&stageId=x','/records?performance=regional&seasonId=x','/results?performance=regional&scope=USD_BY&page=2','/results?performance=regional#x'])assert.equal(readPublicPerformanceRoute(variant,true).state,'invalid');
 assert.equal(performancePagePath(selection),'/competition-contexts/public/performance-v1/results?seriesCode=USD_BY&seasonId=season-1&stageId=stage-1&page=1');
 assert.throws(()=>performancePagePath({...selection,page:21}));
});
test('only an exact stage from verified calendar evidence may be queried',()=>{
 const choice={code:scope,kind:'NATIONAL',countryCode:'BY',label:'Belarus'};
 const calendarSeason={id:season,year:2027,name:'Season',seriesCode:scope,status:'ACTIVE'};
 const calendarStage={id:stage,seriesCode:scope,seasonId:season,status:'PUBLISHED'};
 assert.deepEqual(provenPerformanceTarget(selection,choice,{season:calendarSeason,items:[calendarStage],nextCursor:null}),selection);
 for(const mutated of [{...calendarStage,seriesCode:'KZ'},{...calendarStage,seasonId:'other'},{...calendarStage,status:'DRAFT'}])assert.equal(provenPerformanceTarget(selection,choice,{season:calendarSeason,items:[mutated],nextCursor:null}),null);
 assert.equal(provenPerformanceTarget(selection,choice,{season:calendarSeason,items:[],nextCursor:null}),null);
});
test('strict partial envelope never renders extra fields, total, complete protocol or mixed scope',()=>{
 assert.deepEqual(parsePerformancePage({...base,items:[score]},selection),{items:[score],pagination:base.pagination});
 for(const mutation of [{capability:'READ_ONLY_REGIONAL_PERFORMANCE_PREVIEW'},{complete:true},{officialProtocol:true},{registrationAuthorized:true},{publicActivationAuthorized:true},{stageId:'other'},{seasonId:'other'},{seriesCode:'RU'},{kind:'RECORDS'},{pagination:{...base.pagination,total:1}},{pagination:{...base.pagination,page:2}},{pagination:{...base.pagination,hasMore:true}}])assert.equal(parsePerformancePage({...base,items:[score],...mutation},selection),null);
 for(const row of [{...score,participantId:'hidden'},{...score,athlete:{...score.athlete,id:'hidden'}},{...score,value:'NaN'},{...score,unit:'watts'},{...score,athlete:{...score.athlete,firstName:'x\u001b'}},{...score,place:-1}])assert.equal(parsePerformancePage({...base,items:[row]},selection),null);
 const rec={...score,isCurrent:true};delete rec.place;delete rec.isBest;
 assert.deepEqual(parsePerformancePage({...base,kind:'RECORDS',items:[rec]},{...selection,kind:'RECORDS'}).items,[rec]);
});
test('page window is bounded and status flags cannot contradict returned cardinality',()=>{
 const items=Array.from({length:50},()=>score);
 assert.equal(parsePerformancePage({...base,items,pagination:{page:1,limit:50,hasMore:true,windowLimitReached:false}},selection).pagination.hasMore,true);
 assert.equal(parsePerformancePage({...base,items,pagination:{page:20,limit:50,hasMore:false,windowLimitReached:true}},{...selection,page:20}).pagination.windowLimitReached,true);
 assert.equal(parsePerformancePage({...base,items,pagination:{page:20,limit:50,hasMore:true,windowLimitReached:false}},{...selection,page:20}),null);
 assert.equal(parsePerformancePage({...base,items:[score],pagination:{page:20,limit:50,hasMore:false,windowLimitReached:true}},{...selection,page:20}),null);
 assert.equal(parsePerformancePage({...base,items:Array.from({length:51},()=>score)},selection),null);
});
