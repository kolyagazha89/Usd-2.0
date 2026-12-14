import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeDirectionCoverage} from '../src/admin/season-direction-coverage.ts';

const row=(id,name,athletes,classEntries,actualAthletes)=>({id,name,athletes,classEntries,actualAthletes});
const report=(year,actualParticipants,directions)=>({season:{year},totals:{actualParticipants},directions});

test('share uses unique measured people in the selected season, not total class entries or the sum across directions',()=>{
 const rows=summarizeDirectionCoverage(report(2026,3,[row('spl','SPL',4,8,2),row('bfspl','BFSPL',3,5,2)]));
 assert.deepEqual(rows.map(({id,current})=>[id,current.classEntries,current.share]),[['spl',8,66.67],['bfspl',5,66.67]]);
});

test('direction dynamics match by stable identity and name, retain missing rows and never divide by zero',()=>{
 const old=report(2025,5,[row('spl','SPL',5,7,2),row('wall','Storm Wall',1,1,1),row('bfspl','BFSPL',2,2,0),row('bdw','BDW',1,1,1)]);
 const now=report(2026,6,[row('spl','SPL',6,8,3),row('bfspl','BFSPL',1,1,1),row('bdw','BDW SPL',1,1,1),row('wall-new','Storm Wall',2,2,1)]);
 const byId=new Map(summarizeDirectionCoverage(now,old).map(item=>[item.id,item]));
 assert.deepEqual(byId.get('spl').change,{difference:1,percent:50});
 assert.deepEqual(byId.get('bfspl').change,{difference:1,percent:null});
 assert.equal(byId.get('bdw').change,null);
 assert.equal(byId.get('wall').current,null);
 assert.equal(byId.get('wall-new').baseline,null);
});

test('empty protocols show unknown share and direction deltas, not fabricated zero attendance',()=>{
 const old=report(2025,0,[row('spl','SPL',4,5,0)]);
 const now=report(2026,8,[row('spl','SPL',10,10,8)]);
 const [result]=summarizeDirectionCoverage(now,old);
 assert.equal(result.baseline.actualAthletes,0);
 assert.equal(result.baseline.share,null);
 assert.equal(result.change,null);
});
