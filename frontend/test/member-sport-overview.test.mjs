import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {memberSportEntries} from '../src/participant/member-sport-model.ts';
import {athleteSummary,athleteSeries} from '../src/public/athlete-model.ts';

const cls=(id,name,direction,unit='DB')=>({id,name,unit,direction:{name:direction}});
const spl=cls('spl','SPL A','SPL'), race=cls('race','BassRace 149','BassRace'), wind=cls('wind','Storm Wall','Hurrican','MPS');
const entry=(id,date,classes,results,overrides={})=>({
 id,status:'ACTIVE',stage:{id:'s-'+id,name:'Этап '+id,date,season:{year:2026},status:'COMPLETED',resultsPublishedAt:date},
 car:{id:'private-car',brand:'Lada',model:'2107',isPublic:false,isActive:false},
 classes:classes.map(c=>({id:'rc-'+c.id,class:c})),
 results:results.map(([c,value,place])=>({id:id+'-'+c.id,registrationClassId:'rc-'+c.id,value,place,unit:c.unit})),
 ...overrides
});
test('private sports history joins the authenticated registration classes, including hidden cars',()=>{
 const rows=memberSportEntries([
  entry('later','2026-09-01',[spl,race,wind],[[spl,'153.7',1],[race,'149.9',2],[wind,'28',3]]),
  entry('earlier','2026-05-01',[spl],[[spl,'150.2',3]])
 ]);
 const summary=athleteSummary(rows);
 assert.equal(summary.stages,2);assert.equal(summary.performances,4);assert.equal(summary.wins,1);assert.equal(summary.podiums,4);
 assert.equal(summary.bests.find(x=>x.direction==='SPL').value,153.7);
 assert.equal(summary.bests.some(x=>x.direction==='BassRace'),false);
 assert.deepEqual(athleteSeries(rows).find(x=>x.classId==='spl').points.map(p=>p.value),[150.2,153.7]);
 assert.equal(athleteSeries(rows).find(x=>x.classId==='spl').points[0].carId,'private-car');
 assert.equal(athleteSeries(rows).find(x=>x.classId==='wind').unit,'MPS');
});
test('unpublished, cancelled and deleted stages do not become official achievements',()=>{
 const make=(id,change)=>entry(id,'2026-06-01',[spl],[[spl,160,1]],change);
 const rows=memberSportEntries([
  make('cancel',{status:'CANCELLED'}),
  make('hidden',{stage:{id:'hidden',status:'COMPLETED',resultsPublishedAt:null}}),
  make('deleted',{stage:{id:'deleted',status:'COMPLETED',resultsPublishedAt:'2026-06-01',isDeleted:true}}),
  make('draft',{stage:{id:'draft',status:'DRAFT',resultsPublishedAt:'2026-06-01'}}),
  make('published',{stage:{id:'published',status:'PUBLISHED',resultsPublishedAt:'2026-06-01'}}),
 ]);
 assert.deepEqual(athleteSummary(rows).points.map(p=>p.stageId),['published']);
});
test('dashboard renders personal sports analysis using the private progress chart and no public profile fetch',async()=>{
 const [dashboard,sports,app]=await Promise.all(['../src/participant/MemberDashboard.tsx','../src/participant/MemberSportOverview.tsx','../src/StaffPortal.tsx'].map(p=>readFile(new URL(p,import.meta.url),'utf8')));
 assert.match(dashboard,/<MemberSportOverview registrations=\{registrations\}/);
 assert.match(sports,/<MemberSportProgress entries=\{entries\}/);
 const [publicPassport,achievements,garage]=await Promise.all(['../src/public/AthletePassport.tsx','../src/participant/MemberSportAchievements.tsx','../src/participant/MemberCarSport.tsx'].map(p=>readFile(new URL(p,import.meta.url),'utf8')));
 assert.match(publicPassport,/<Progress entries=/);assert.doesNotMatch(publicPassport,/MemberSportProgress/);assert.match(achievements,/<MemberSportProgress entries=/);assert.match(garage,/<MemberSportProgress entries=/);
 assert.match(sports,/athleteSummary\(entries\)/);
 assert.doesNotMatch(sports,/apiGet|fetch\(/);
 assert.match(app,/apiGet<any>\('\/registrations\/me'\)/);
});

test('sport statistics apply an active stage ban but keep another published stage',()=>{
 const rows=memberSportEntries([
  entry('later','2026-09-01',[spl],[[spl,170,1]]),
  entry('earlier','2026-05-01',[spl],[[spl,150,3]])
 ],[{id:'stage-ban',scope:'STAGE',stageId:'s-later',status:'ACTIVE'}]);
 assert.deepEqual(athleteSummary(rows).points.map(point=>point.stageId),['s-earlier']);
});


test('member sport reuses the active cabinet palette without changing the public passport',async()=>{
 const [member,staff,passport]=await Promise.all(['../src/participant/member-sport.css','../src/admin/staff-components.css','../src/public/athlete-passport.css'].map(p=>readFile(new URL(p,import.meta.url),'utf8')));
 assert.match(member,/body \.participant-portal\.usd-member :is\(\.member-sport-overview,\.member-car-sport \.ath-shell\)\s*\{/);
 for(const [name,value] of [['ath-bg','usd-member-panel'],['ath-panel','usd-member-deep'],['ath-line','usd-member-outline'],['ath-text','usd-member-copy'],['ath-muted','usd-member-muted']])assert.ok(member.includes(`--${name}:var(--${value})`));
 assert.match(member,/\.ath-chart\{background:var\(--ath-panel\)\}/);
 assert.match(staff,/body \.participant-portal\.usd-member :is\(\.member-sport-overview,\.member-car-sport\) \.ath-panel \{/);
 assert.match(passport,/\.ath-shell\{--ath-bg:var\(--usd-card\)/);
 assert.match(passport,/\.ath-awards svg\{color:#e3ba70\}/);
});
