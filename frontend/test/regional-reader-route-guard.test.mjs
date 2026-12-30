import test from 'node:test';
import assert from 'node:assert/strict';
import {invalidRegionalReaderMarkerRoute} from '../src/public/regional-reader-route-guard.ts';
test('explicit regional reader marker on any wrong public path fails instead of reaching RU fallback',()=>{
 for(const path of ['/stages/stage-ru?calendar=regional','/stages/stage-ru?performance=regional','/?calendar=regional','/?performance=regional','/hall-of-fame?performance=regional','/hall-of-fame?calendar=regional','/results?calendar=regional','/records?calendar=regional','/stages?performance=regional','/news?calendar=regional','/participants?performance=regional','/Results?performance=regional','/Stages?calendar=regional','/stages/stage-ru/?Calendar%5B%5D=regional','/results/?PERFORMANCE=regional','/records?performance.alias=regional','/?%63alendar=regional'])assert.equal(invalidRegionalReaderMarkerRoute(path),true,path);
});
test('mixed, duplicate or wrong-value marker is rejected before either specialized reader',()=>{
 for(const path of ['/stages?calendar=regional&performance=regional','/results?performance=regional&calendar=regional','/records?performance=regional&Calendar%5B%5D=regional','/stages?calendar=regional&calendar=regional','/results?performance=regional&performance=regional','/stages?calendar=','/records?performance=other','/results?performance=regional#other'])assert.equal(invalidRegionalReaderMarkerRoute(path),true,path);
});
test('only canonical matching marker is handed to dedicated reader, ordinary queries untouched',()=>{
 for(const path of ['/stages?calendar=regional','/stages/?calendar=regional&scope=BY','/results?performance=regional&scope=BY&seasonId=s&stageId=t','/records/?performance=regional','/','/stages/stage-ru','/stages?status=open&stageQuery=calendar','/results?scope=RU&stageId=selected','/hall-of-fame?year=2027','/news?view=calendar','/participants?search=performance'])assert.equal(invalidRegionalReaderMarkerRoute(path),false,path);
});
