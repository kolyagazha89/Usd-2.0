import test from 'node:test';
import assert from 'node:assert/strict';
import {groupRecordTimeline} from '../src/public/RecordTimelineModel.ts';

const row = (sourceId, patch={}) => ({
 source:'record',sourceId,class:{id:'class-1'},rulesVersion:'2026.1',
 unit:'DB',occurredAt:'2026-03-16T00:00:00Z',...patch,
});
test('timeline combines chronological pages without mixing discipline, unit, or rules edition',()=> {
 const results=Object.freeze([
  row('old'), row('latest',{occurredAt:'2026-12-15T00:00:00Z'}),
  row('sport-only',{source:'result'}), row('different-unit',{unit:'MPS'}),
  row('different-class',{class:{id:'class-2'}}),row('different-rules',{rulesVersion:'2026.2'}),
 ]);
 assert.deepEqual(groupRecordTimeline(results).map(group=>group.points.map(p=>p.sourceId)),
  [['latest','old'],['different-unit'],['different-class'],['different-rules']]);
 assert.equal(results[0].sourceId,'old');
});
test('unknown rule versions do not imply comparability',()=>{
 assert.deepEqual(groupRecordTimeline([
  row('archived',{rulesVersion:null}),row('imported',{rulesVersion:' '}),
 ]).map(group=>group.points.length),[1,1]);
});
