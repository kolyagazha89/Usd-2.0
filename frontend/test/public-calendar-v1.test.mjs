import {test} from 'node:test';
import assert from 'node:assert/strict';
import {publicCalendarEnabled,readPublicCalendarRoute,publicCalendarHref,parseCalendarCatalog,parseCalendarSeasons,parseCalendarStages,appendCalendarPage,calendarPagePath} from '../src/public/public-calendar-v1-model.ts';
const flags={version:1,capability:'PUBLIC_CALENDAR_ONLY_V1',readOnly:true,calendarAuthorized:true,publicActivationAuthorized:false,registrationAuthorized:false};
const by={code:'USD_BY',kind:'NATIONAL',countryCode:'BY'},intl={code:'INT',kind:'INTERNATIONAL',countryCode:null};
const fixtureSeason={id:'season-by',year:2027,name:'Сезон',seriesCode:'USD_BY',status:'ACTIVE'};
const fixtureStage={id:'stage-by',seasonId:'season-by',seriesCode:'USD_BY',stageNumber:1,name:'Этап',city:'Минск',date:'2027-01-30T12:00:00.000Z',hostCountryCode:'BY',status:'PUBLISHED',kind:'REGULAR',schedule:{status:'ZONED',calendarDate:'2027-01-30',timeZone:'Europe/Minsk',localTime:'12:00',startsAt:'2027-01-30T09:00:00.000Z'}};
test('exact build gate, LAN deny and no legacy fallback for a calendar-specific link',()=>{
 assert.equal(publicCalendarEnabled('true',false),false);assert.equal(publicCalendarEnabled('ISOLATED_PUBLIC_CALENDAR_READ_V1',true),false);assert.equal(publicCalendarEnabled('ISOLATED_PUBLIC_CALENDAR_READ_V1',false),true);
 assert.equal(readPublicCalendarRoute('/stages',true),null);assert.equal(readPublicCalendarRoute('/stages?scope=RU',true),null);assert.equal(readPublicCalendarRoute('/results?scope=USD_BY',true),null);assert.equal(readPublicCalendarRoute('/stages/old?scope=USD_BY',true),null);
 assert.deepEqual(readPublicCalendarRoute('/stages?calendar=regional',false),{state:'unsupported'});assert.deepEqual(readPublicCalendarRoute('/stages?calendar=regional&scope=RU',true),{state:'unsupported'});assert.throws(()=>publicCalendarHref('RU'));assert.throws(()=>calendarPagePath('seasons','RU',null,null));assert.deepEqual(readPublicCalendarRoute('/stages?scope=USD_BY',false),{state:'unsupported'});
 assert.deepEqual(readPublicCalendarRoute(publicCalendarHref('USD_BY','season-by'),true),{state:'ready',seriesCode:'USD_BY',seasonId:'season-by'});
 for(const path of ['/stages?calendar=regional&scope=USD_BY&scope=RU','/stages?calendar=regional&seasonId=id','/stages?calendar=regional&scope=by','/stages?calendar[]=regional','/stages?calendar=regional&scope=USD_BY&season=2027','/stages?calendar=other'])assert.deepEqual(readPublicCalendarRoute(path,true),{state:'invalid'},path);
 assert.equal(calendarPagePath('stages','USD_BY','season-by','cursor'),'/competition-contexts/public/calendar-v1/stages?seriesCode=USD_BY&seasonId=season-by&cursor=cursor');
});
test('catalog requires exact dedicated capability and national code is not country alias',()=>{
 const raw={...flags,items:[{...by,label:'USD Беларусь'},{...intl,label:'Международный'}]};assert.deepEqual(parseCalendarCatalog(raw),raw.items);
 for(const row of [{...flags,capability:'FOUNDATION_ONLY',items:raw.items},{...raw,registrationAuthorized:true},{...raw,publicActivationAuthorized:true},{...raw,items:[{...by,code:'RU',label:'Bad'}]},{...raw,items:[{code:'RU',kind:'NATIONAL',countryCode:'RU',label:'Россия'},...raw.items]},{...raw,items:[...raw.items,{...by,code:'BY',label:'Bad'}]}])assert.equal(parseCalendarCatalog(row),null);
});
test('seasons/stages parse explicit context and reject accidental RU/foreign or malformed scope',()=>{
 const seasons={...flags,series:by,items:[fixtureSeason],limit:30,nextCursor:null};assert.deepEqual(parseCalendarSeasons(seasons,by),{items:[fixtureSeason],nextCursor:null});assert.equal(parseCalendarSeasons(seasons,intl),null);
 const stages={...flags,series:by,season:fixtureSeason,items:[fixtureStage],limit:12,nextCursor:null};assert.equal(parseCalendarStages(stages,by,'season-by')?.items[0].id,'stage-by');
 for(const row of [{...stages,series:intl},{...stages,season:{...fixtureSeason,seriesCode:'RU'}},{...stages,items:[{...fixtureStage,seriesCode:'RU'}]},{...stages,items:[{...fixtureStage,hostCountryCode:null}]},{...stages,items:[{...fixtureStage,status:'DRAFT'}]},{...stages,items:[{...fixtureStage,date:'2027-02-30T12:00:00.000Z'}]}])assert.equal(parseCalendarStages(row,by,'season-by'),null);
 const hostile={...stages,items:[{...fixtureStage,registrationOpen:true,participant:{secret:'x'},resultsPublishedAt:'today',schedule:{...fixtureStage.schedule,privateScheduleSecret:'x'}}]};const parsed=parseCalendarStages(hostile,by,'season-by');assert.ok(parsed);assert.doesNotMatch(JSON.stringify(parsed),/registrationOpen|participant|resultsPublishedAt|privateScheduleSecret/);
});
test('pagination refuses overlap, reused cursor, no implicit continuation',()=>{
 const previous={items:[{id:'one'}],nextCursor:'c1'},next={items:[{id:'two'}],nextCursor:'c2'};assert.deepEqual(appendCalendarPage(previous,next,new Set(['c1'])),{items:[{id:'one'},{id:'two'}],nextCursor:'c2'});
 for(const invalid of [{items:[{id:'one'}],nextCursor:null},{...next,nextCursor:'c1'},{...next,nextCursor:'c0'}])assert.equal(appendCalendarPage(previous,invalid,new Set(['c0','c1'])),null);
});
