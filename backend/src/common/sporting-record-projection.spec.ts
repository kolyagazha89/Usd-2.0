import {jest} from '@jest/globals';
import {countRussianRecords,readRussianRecordIds,readRussianRecordParticipantRows} from './sporting-projection-scope';
describe('record proof SQL',()=>{
 const db=()=>({$queryRaw:jest.fn<any>().mockResolvedValue([{count:3,id:'safe',participantId:'owner'}])}) as any;
 it('validates actual registration/class/number with cross-table scalar proofs prior to count',async()=>{
  const tx=db();expect(await countRussianRecords(tx,{participantId:'owner',current:true})).toBe(3);
  const sql=tx.$queryRaw.mock.calls[0][0];expect(sql.sql).toContain('rn."registrationId"=reg.id');
  expect(sql.sql).toContain('rn."stageId"=reg."stageId"');expect(sql.sql).toContain('rc."classId"=rec."classId"');
  expect(sql.sql).toContain('rec."participantId"=reg."participantId"');expect(sql.sql).toContain('rec."carId"=reg."carId"');
  expect(sql.sql).toContain('rec."stageId"=rs.id');expect(sql.sql).toContain('rec."seasonId"=s.id');
  expect(sql.sql).toContain('rec."isCurrent"');expect(sql.values).toContain('owner');
 });
 it('allows season-only detached history solely for explicit report scope, not unscoped counts',async()=>{
  const tx=db();await readRussianRecordIds(tx,{participantId:'owner'});
  const general=tx.$queryRaw.mock.calls[0][0].sql;expect(general).not.toContain('rec."stageId" IS NULL AND rec."seasonId" IS NOT NULL');
  await readRussianRecordIds(tx,{reportSeasonIds:['season'],stageNumbers:[1]});
  const report=tx.$queryRaw.mock.calls[1][0];expect(report.sql).toContain('rec."stageId" IS NULL AND rec."seasonId" IS NOT NULL');
  expect(report.sql).toContain('rec."seasonId" IN');expect(report.sql).toContain('ds."stageNumber" IN');
  expect(report.values).toEqual(expect.arrayContaining(['season',1]));
 });
 it('does not execute empty cohort SQL or implicitly count other owners',async()=>{
  const tx=db();expect(await readRussianRecordParticipantRows(tx,[])).toEqual([]);expect(tx.$queryRaw).not.toHaveBeenCalled();
  await readRussianRecordParticipantRows(tx,['p1','p2']);
  const sql=tx.$queryRaw.mock.calls[0][0];expect(sql.sql).toContain('rec."participantId" IN');expect(sql.values).toEqual(expect.arrayContaining(['p1','p2']));
 });
});
