import test from 'node:test';
import assert from 'node:assert/strict';
import {searchAdminDirectory} from '../src/admin/global-search-model.ts';
test('global search matches names, teams, cross-script plates and stage-specific numbers',()=>{
 const source={participants:[{id:'p',lastName:'Иванов',firstName:'Иван',team:'Pride'}],cars:[{id:'c',brand:'Lada',model:'Vesta',registrationNumber:'А123ВС72',participant:{lastName:'Иванов'}}],teams:[{id:'t',name:'Pride'}],stages:[{id:'s',name:'Кубок',city:'Тюмень'}],registrations:[{id:'r',stageId:'s',participantNumber:35,participant:{lastName:'Иванов'},stage:{name:'Кубок'}}]};
 assert.ok(searchAdminDirectory(source,'A123BC72').some(x=>x.path==='/admin/cars?carId=c'));
 assert.ok(searchAdminDirectory(source,'Иванов Иван').some(x=>x.path==='/admin/participants?view=p'));
 assert.ok(searchAdminDirectory(source,'Pride').some(x=>x.path==='/admin/teams?teamId=t'));
 assert.deepEqual(searchAdminDirectory(source,'№35').map(x=>x.path),['/admin/registrations?stageId=s&registrationId=r']);
 assert.deepEqual(searchAdminDirectory(source,''),[]);
});
