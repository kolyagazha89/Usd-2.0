import test from 'node:test';
import assert from 'node:assert/strict';
import {protocolScope,readProtocol,protocolQuery} from '../src/public/public-protocol.ts';

const stage=(id,year,extra={})=>({id,date:year+'-09-10',status:'COMPLETED',resultsPublishedAt:'published',...extra});
const stages=[stage('cup',2026),stage('archive',2025),stage('empty',2026,{season:{year:2025}}),
 stage('future',2027,{status:'PUBLISHED',resultsPublishedAt:null}),stage('removed',2024,{isDeleted:true}),stage('draft',2025,{status:'DRAFT'})];
const scope=params=>protocolScope(stages,new URLSearchParams(params));

test('season is authoritative, published options only, discovery stays in scope and skips empty stages',async()=>{
 const selection=scope('season=2025&stageId=cup');
 assert.deepEqual(selection.years,['2027','2026','2025']);
 assert.deepEqual(selection.options.map(s=>s.id),['empty','archive']);
 const calls=[];
 const result=await readProtocol(selection,async id=>{calls.push(id);return id==='empty'?[]:[id]});
 assert.deepEqual(calls,['empty','archive']);
 assert.deepEqual(result,{stageId:'archive',rows:['archive']});
});
test('unpublished or absent seasons and unknown explicit stages never show unrelated results',async()=>{
 for(const query of ['stageId=','season=2025&stageId=','season=2027','season=2027&stageId=future','season=2028','stageId=removed','stageId=future','stageId=missing','season=2026&stageId=missing']){
  let calls=0;
  const result=await readProtocol(scope(query),async()=>{calls++;return ['wrong']});
  assert.equal(calls,0,query);
  assert.deepEqual(result.rows,[]);
 }
});
test('valid deep links read only that stage; a 404 is empty, transient failures support retry',async()=>{
 const selection=scope('stageId=archive');
 assert.deepEqual(await readProtocol(selection,async id=>[id]),{stageId:'archive',rows:['archive']});
 assert.deepEqual(await readProtocol(selection,async()=>{throw {status:404}}),{stageId:'archive',rows:[]});
 await assert.rejects(readProtocol(scope('season=2025'),async id=>{
  if(id==='empty')throw Error('offline');
  return ['older'];
 }),/unavailable/,'an unavailable latest protocol must not silently become an older one');
 for(const query of ['stageId=archive','season=2025']) await assert.rejects(readProtocol(scope(query),async()=>{throw Error('offline')}));
});
test('drop only unavailable sport filters, respect class direction, preserve user search',()=>{
 const groups=[{key:'one',direction:'SPL'},{key:'two',direction:'BFSPL'}];
 const params=new URLSearchParams({direction:'BFSPL',class:'two',q:'Иван'});
 assert.equal(protocolQuery(params,groups).toString(),params.toString());
 assert.deepEqual(Object.fromEntries(protocolQuery(params,groups.slice(0,1))),{q:'Иван'});
 params.set('class','one');
 assert.deepEqual(Object.fromEntries(protocolQuery(params,groups)),{q:'Иван',direction:'BFSPL'});
});
