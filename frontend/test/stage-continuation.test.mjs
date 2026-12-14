import test from 'node:test';
import assert from 'node:assert/strict';
import {stageFromNext,stageLogin,stagePath,rememberStage,pendingStage,garagePath,resumableCar} from '../src/participant/stage-continuation.ts';
test('stage signup: exact internal URL only',()=>{
 assert.equal(stageFromNext(new URL('https://x.invalid'+stageLogin('A_b-01')).searchParams.get('next')),'A_b-01');
 for(const bad of ['//host','/participant/register?stageId=1&stageId=2','/participant/register?stageId=a&next=/admin','/participant/register?stageId=%2fadmin','/participant/register?stageId=..','/participant/register?stageId=a#token=x'])assert.equal(stageFromNext(bad),'');
});
test('confirmation hint: expires, no credentials, clearable, resilient to storage denial',()=>{
 const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
 rememberStage('cup',storage,100);
 assert.deepEqual(Object.keys(JSON.parse([...map.values()][0])),['stage','at']);
 assert.equal(pendingStage(storage,200),'cup');assert.equal(pendingStage(storage,99),'');
 assert.equal(pendingStage(storage,100+3600001),'');
 rememberStage('cup',storage,100);rememberStage('',storage);assert.equal(pendingStage(storage,101),'');
 assert.equal(pendingStage({getItem(){throw Error()}}),'');rememberStage('x',{});
});
test('equipment return: only current own active vehicle, never repeat registered car',()=>{
 assert.equal(garagePath('cup'),'/participant/car/new?stageId=cup');
 assert.equal(garagePath('cup','car1'),'/participant/configurations?carId=car1&stageId=cup');
 assert.equal(stagePath('cup','car1'),'/participant/register?stageId=cup&resumeCar=car1');
 const valid=new URLSearchParams('stageId=cup&resumeCar=car1');
 assert.equal(resumableCar(valid,'cup',[{id:'car1'}],()=>false),'car1');
 for(const [stage,cars,used] of [['cup',[],false],['cup',[{id:'car1',isActive:false}],false],['cup',[{id:'car1'}],true],['other',[{id:'car1'}],false]])assert.equal(resumableCar(valid,stage,cars,()=>used),'');
});
