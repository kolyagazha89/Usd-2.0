import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groupProtocol,officialPlace,leaderGap,protocolMatches,scoreDirection} from '../src/public/scoreboard-model.ts';
const row=(id,classId,direction,place,value,unit='DB',name='Limited',person={firstName:'Иван'})=>({id,place,value,unit,registrationClass:{class:{id:classId,name,unit,direction:{name:direction}}},registration:{participant:person,car:{brand:'Lada',model:'2114'}}});
test('protocol is split by class identity and unit, never by display name alone',()=>{
 const rows=[row('a','1','SPL',2,159),row('b','1','SPL',1,160),row('c','2','SPL',1,155),row('d','1','SPL',1,35,'MPS')];
 const groups=groupProtocol(rows);
 assert.equal(groups.length,3);
 assert.deepEqual(groups.find(g=>g.rows.some(r=>r.id==='a')).rows.map(r=>r.id),['b','a']);
 assert.deepEqual(rows.map(r=>r.id),['a','b','c','d']);
});
test('official ties, missing places and race rankings are never recalculated',()=>{
 const rows=[row('x','1','BassRace',2,139.99),row('y','1','BassRace',1,139.8),row('z','1','BassRace',1,139.7),row('u','1','BassRace',null,140),row('v','1','BassRace',0,140)];
 const g=groupProtocol(rows)[0];
 assert.deepEqual(g.rows.map(r=>r.id),['y','z','x','u','v']);
 assert.equal(officialPlace(g.rows[3]),null);
 assert.equal(leaderGap(g,g.rows[2]),null);
});
test('leader gap requires same class and valid official leader, never compares race scores',()=>{
 const a=row('a','1','SPL',1,160),b=row('b','1','SPL',2,158.25);
 const g=groupProtocol([b,a])[0];
 assert.equal(leaderGap(g,b),1.75);
 assert.equal(leaderGap(g,a),0);
 assert.equal(leaderGap(g,row('c','2','SPL',2,150)),null);
 const invalid=row('d','1','SPL',3,null);
 assert.equal(leaderGap(groupProtocol([a,invalid])[0],invalid),null);
 assert.equal(leaderGap(groupProtocol([b])[0],b),null);
 const higher=row('h','1','SPL',2,161);
 assert.equal(leaderGap(groupProtocol([a,higher])[0],higher),null);
});
test('legacy race and wind classes get their own direction, search is case and ё insensitive',()=>{
 assert.equal(scoreDirection(row('a','1','SPL',1,140,'DB','BassRace 139.9')),'BassRace');
 assert.equal(scoreDirection(row('b','2','SPL',1,35,'MPS','Storm Wall')),'Hurrican');
 assert.equal(scoreDirection({class:{name:'Limited',direction:{code:'SPL'}}}),'SPL');
 assert.equal(protocolMatches(row('c','3','BFSPL',1,140,'DB','Mad-X',{lastName:'Фёдоров'}),'федоров 2114'),true);
 assert.equal(protocolMatches(row('d','4','SPL',1,150),'неизвестный'),false);
});

test('displayed numbers support padding, exact № searches and mixed names without changing car lookup',()=>{
 const r=row('a','1','SPL',1,149);
 r.registration.participantNumber=7;
 for(const term of ['№ 007','007','№7 Иван','Иван № 007','2114','Lada']) assert.equal(protocolMatches(r,term),true,term);
 for(const other of [17,70,107]){
  r.registration.participantNumber=other;
  assert.equal(protocolMatches(r,'№ 007'),false);
 }
 r.registrationClass.number={number:7};
 for(const term of ['№ 007','007','7']) assert.equal(protocolMatches(r,term),true,term);
 r.registrationClass.number='007';
 assert.equal(protocolMatches(r,'№7'),true);
 assert.equal(protocolMatches(r,'№107'),false);
 assert.equal(protocolMatches(r,'№2114'),false);
});
