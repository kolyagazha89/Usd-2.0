import {readFileSync} from 'node:fs';
import {join} from 'node:path';

it('locks rank before record pairs, rejects changed class sets and rebuilds affected measurement projections inside commit',()=>{
 const source=readFileSync(join(process.cwd(),'src/imports/imports.service.ts'),'utf8');
 const commit=source.slice(source.indexOf('async commitImport('),source.indexOf('async checkImport('));
 const rank=commit.indexOf("'usd-result-rank:'+importJob.stageId");
 const record=commit.indexOf("hashtext('usd-record:RU')");
 const write=commit.indexOf("existingAction === 'REPLACE'");
 const rebuild=commit.indexOf("records.recalculateCurrentRecordForClass(tx,'RU',classId)");
 const markCommitted=commit.lastIndexOf('await tx.importJob.update(');
 expect(rank).toBeGreaterThan(-1);expect(record).toBeGreaterThan(rank);
 expect(commit).toContain('if(!lockedRecordClasses.has(classId))');
 expect(write).toBeGreaterThan(record);expect(rebuild).toBeGreaterThan(write);expect(markCommitted).toBeGreaterThan(rebuild);
 expect(commit).toContain("existingResult.verificationStatus==='VERIFIED'&&!sameExistingResult");
 expect(commit).toContain("if(!historicalResults){derivedRecordClasses.add(classId);derivedRankClasses.add(classId);}");
 expect(commit).toContain('ranking.recalculateInTransaction(tx,importJob.stageId,classId)');
});
