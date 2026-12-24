import test from 'node:test';
import assert from 'node:assert/strict';
import {changedStageFields,normalizeStage} from '../src/admin/stage-edit-patch.ts';

const original={id:'legacy',stageKind:'REGULAR',name:'Этап',city:'Тюмень',date:'2026-09-10T10:17:23.000Z',startTimeMsk:null,status:'COMPLETED',registrationOpen:false,venue:'Стадион',description:'Старое описание',seasonId:'season-a'};
const displayed={...original,date:'2026-09-10',startTimeMsk:'10:00'};
test('label an old published stage as Final without rewriting its time or season',()=>{
 assert.deepEqual(changedStageFields({...displayed,stageKind:'FINAL',seasonId:'season-b'},original),{stageKind:'FINAL'});
});
test('editing the date or start time still sends only the changed value',()=>{
 assert.deepEqual(changedStageFields({...displayed,date:'2026-09-11'},original),{date:'2026-09-11T12:00:00'});
 assert.deepEqual(changedStageFields({...displayed,startTimeMsk:'13:25'},original),{startTimeMsk:'13:25'});
 assert.deepEqual(changedStageFields(displayed,original),{});
});
test('stage creation keeps season and default time',()=>{
 const created=normalizeStage({name:'Новый',date:'2026-09-11',seasonId:'season-a'});
 assert.equal(created.seasonId,'season-a');assert.equal(created.date,'2026-09-11T12:00:00');assert.equal(created.startTimeMsk,'10:00');
});
