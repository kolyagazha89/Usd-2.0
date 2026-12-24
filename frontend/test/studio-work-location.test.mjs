import {test} from 'node:test';
import assert from 'node:assert/strict';
import {studioWorkLocation} from '../src/studios/studio-work-location.ts';

const row={id:'own',name:'Студия',description:'',canComposeStudioWork:true,isActive:true,isPublished:true,ownerHidden:true,revision:'2'.repeat(64),profile:{city:'Тюмень',contactUrl:'https://example.test/contact',verifiedOn:'2026-01-01',services:['DSP'],works:[{id:'p',title:'Проект',description:'Работа',url:'https://example.test/p'}]},archivedWorks:[{id:'a',title:'Архив'}]};
test('only an identified work in one side of the private cabinet locates a movement',()=>{
 assert.equal(studioWorkLocation(row,'own','a')?.location,'archive');
 assert.equal(studioWorkLocation(row,'own','p')?.location,'portfolio');
 assert.equal(studioWorkLocation(row,'other','a'),undefined);
 assert.equal(studioWorkLocation(row,'own','gone'),undefined);
});
test('unreadable, ambiguous and non-owner receipts never confirm the move',()=>{
 for(const bad of [null,{}, {success:true},{...row,archivedWorks:undefined},{...row,archivedWorks:[null]},
   {...row,ownerHidden:undefined},{...row,revision:'2'},{...row,profile:{...row.profile,works:[{id:'p',title:'Проект'}]}},
   {...row,profile:{...row.profile,contactUrl:undefined}},{...row,canComposeStudioWork:false},{...row,revision:''},{...row,profile:{}},
   {...row,archivedWorks:[...row.archivedWorks,...row.profile.works]},{...row,archivedWorks:[...row.archivedWorks,...row.archivedWorks]}]){
  assert.equal(studioWorkLocation(bad,'own','a'),undefined);
 }
});
