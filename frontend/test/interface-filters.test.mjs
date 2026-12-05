import test from 'node:test';
import assert from 'node:assert/strict';
import {filterMemberRegistrations,registrationGroup,filterCalendarStages,memberEntriesForCar} from '../src/participant/interface-filters.ts';
const now=new Date('2026-12-05T12:00:00Z');
const rows=[
 {id:'future',status:'ACTIVE',stage:{name:'Кубок Севера',city:'Тюмень',date:'2026-12-12',status:'PUBLISHED'},car:{id:'a',brand:'Lada',model:'2107'},numbers:[{number:35}]},
 {id:'past',status:'ACTIVE',stage:{name:'Финал',city:'Краснодар',date:'2026-11-28',status:'COMPLETED'},car:{id:'b',brand:'BMW',model:'X5'}},
 {id:'cancel',status:'CANCELLED',stage:{date:'2026-12-12',status:'PUBLISHED'},carId:'a'},
 {id:'today',status:'ACTIVE',stage:{date:'2026-12-05T00:00:00Z',status:'PUBLISHED'}},
 {id:'unknown',status:'ACTIVE',stage:{date:'invalid'}}
];
test('registration grouping keeps today active, cancelled distinct and unknown dates visible',()=>{
 assert.deepEqual(rows.map(r=>registrationGroup(r,now)),['active','history','cancelled','active','active']);
 assert.deepEqual(filterMemberRegistrations(rows,'history','',now).map(r=>r.id),['past']);
 assert.deepEqual(filterMemberRegistrations(rows,'all','',now).map(r=>r.id),rows.map(r=>r.id));
});
test('registration search combines car, place, stage and assigned numbers',()=>{
 assert.deepEqual(filterMemberRegistrations(rows,'all','лада',now),[]);
 assert.deepEqual(filterMemberRegistrations(rows,'all','lada тюмень 35',now).map(r=>r.id),['future']);
 assert.deepEqual(filterMemberRegistrations(rows,'cancelled','BMW',now),[]);
 assert.deepEqual(filterMemberRegistrations(rows,'all','краснодар',now).map(r=>r.id),['past']);
});
test('calendar search and state distinguish completed from open registrations',()=>{
 const stages=[{id:'a',status:'PUBLISHED',registrationOpen:true,name:'Тюмень',date:'2026-12-10'},
 {id:'b',status:'COMPLETED',registrationOpen:true,name:'Финал',city:'Тюмень',date:'2026-11-28'},
 {id:'c',status:'PUBLISHED',registrationOpen:true,name:'Прошедший',date:'2026-11-01'},
 {id:'d',status:'PUBLISHED',registrationOpen:false,name:'Кубок',date:'2026-12-20'}];
 assert.deepEqual(filterCalendarStages(stages,'open','',now).map(s=>s.id),['a']);
 assert.deepEqual(filterCalendarStages(stages,'completed','тюмень',now).map(s=>s.id),['b']);
 assert.deepEqual(filterCalendarStages(stages,'all','',now).map(s=>s.id),['a','b','c','d']);
});
test('car history never leaks another car and keeps archived identifiers',()=>{
 assert.deepEqual(memberEntriesForCar(rows,'a').map(r=>r.id),['future','cancel']);
 assert.deepEqual(memberEntriesForCar(rows,'missing'),[]);
 assert.deepEqual(memberEntriesForCar(rows,''),[]);
});
