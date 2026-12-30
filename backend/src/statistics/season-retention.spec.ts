import {jest} from '@jest/globals';
import {measuredSeasonAthletes,summarizeSeasonRetention,readSeasonRetention} from './season-retention';

const stage=(id:string,status:string)=>({id,status});
const choice=(verificationStatus:string,isHistorical=false)=>({results:[{verificationStatus,isHistorical}]});
const row=(participantId:string,stageId:string,classes:ReturnType<typeof choice>[],status='ACTIVE')=>({participantId,stageId,classes,status});

describe('retention by archived results',()=>{
 it('uses in-scope completed results and stable people, not registration numbers or profile age',()=>{
  const result=measuredSeasonAthletes([stage('selected','COMPLETED'),stage('live','PUBLISHED')],[
   row('prior','selected',[choice('NOT_REQUIRED'),choice('VERIFIED',true)]),
   row('prior','selected',[choice('VERIFIED')]),
   row('new','selected',[choice('NOT_REQUIRED')]),
   row('registration-only','selected',[]),
   row('stale-import','selected',[choice('NOT_REQUIRED',true)]),
   row('needs-review','selected',[choice('PENDING')]),
   row('live-result','live',[choice('NOT_REQUIRED')]),
   row('other-stage','omitted',[choice('NOT_REQUIRED')]),
   row('cancelled','selected',[choice('NOT_REQUIRED')],'CANCELLED'),
  ]);
  expect(result).toEqual(['prior','new']);
 });
 it('does not equate missing earlier results with all new arrivals',()=>{
  expect(summarizeSeasonRetention(3,{priorStageCount:4,priorStagesWithResults:0,returningAthletes:0})).toEqual({
   measuredAthletes:3,withPriorResult:null,withoutPriorResult:null,priorStageCount:4,priorStagesWithResults:0,
  });
 });
 it('keeps archive coverage separate from its observed repeat participants',()=>{
  expect(summarizeSeasonRetention(3,{priorStageCount:6,priorStagesWithResults:2,returningAthletes:1})).toEqual({
   measuredAthletes:3,withPriorResult:1,withoutPriorResult:2,priorStageCount:6,priorStagesWithResults:2,
  });
  expect(summarizeSeasonRetention(0,{priorStageCount:2,priorStagesWithResults:1,returningAthletes:0}).withoutPriorResult).toBeNull();
 });
});

describe('retention internal cohort identity',()=>{
 const ru={seasonId:'season-ru',seriesCode:'RU' as const,year:2027,participantIds:['same','same','new']};
 const kz={seasonId:'season-kz',seriesCode:'KZ' as const,year:2027,participantIds:['same']};
 const coverage=(cohort:typeof ru|typeof kz,returningAthletes:number)=>({seasonId:cohort.seasonId,seriesCode:cohort.seriesCode,year:cohort.year,priorStageCount:2,priorStagesWithResults:1,returningAthletes});
 it('selects actual season identity and keeps same-year RU/KZ cohorts separate while deduplicating people',async()=>{
  const rows=[coverage(ru,1),coverage(kz,0)];
  const db:any={$queryRaw:jest.fn<any>().mockResolvedValue(rows)};
  expect(await readSeasonRetention(db,[ru,kz] as any)).toEqual(rows);
  const [query,values]=db.$queryRaw.mock.calls[0];
  const sql=query.join('');
  expect(sql).toContain('s.id=sc."seasonId"');
  expect(sql).toMatch(/COALESCE\(s\."seriesCode",'RU'\)\s*=\s*sc\."seriesCode"/);
  expect(sql).toMatch(/s.year\s*<\s*sc.year/);
  expect(sql).not.toContain('max(year)');
  expect(sql.match(/rc\.id=score\."registrationClassId" AND rc\."registrationId"=r\.id/g)).toHaveLength(2);
  expect(sql.match(/rn\.id=rc\."numberId" AND rn\."registrationId"=r\.id AND rn\."stageId"=r\."stageId"/g)).toHaveLength(2);
  expect(JSON.parse(values)).toEqual([{...ru,participantIds:['same','new']},kz]);
 });
 it('does not query the database for empty input; rejects duplicate cohort IDs before SQL',async()=>{
  const db:any={$queryRaw:jest.fn<any>().mockResolvedValue([])};
  expect(await readSeasonRetention(db,[])).toEqual([]);
  expect(db.$queryRaw).not.toHaveBeenCalled();
  await expect(readSeasonRetention(db,[ru,{...ru,seriesCode:'KZ'}] as any)).rejects.toMatchObject({status:400});
  expect(db.$queryRaw).not.toHaveBeenCalled();
 });
 it('fails closed if the exact season identity cannot be proved by the database',async()=>{
  const db:any={$queryRaw:jest.fn<any>().mockResolvedValue([])};
  await expect(readSeasonRetention(db,[ru] as any)).rejects.toMatchObject({status:409});
 });
});

test('accepts a fourth canonical series only with matching database cohort identity',async()=>{
 const by={seasonId:'season-by',seriesCode:'BY',year:2027,participantIds:['synthetic']};
 const evidence={seasonId:by.seasonId,seriesCode:'BY',year:2027,priorStageCount:1,priorStagesWithResults:1,returningAthletes:1};
 const db:any={$queryRaw:jest.fn<any>().mockResolvedValueOnce([evidence]).mockResolvedValueOnce([])};
 expect(await readSeasonRetention(db,[by] as any)).toEqual([evidence]);
 expect(JSON.parse(db.$queryRaw.mock.calls[0][1])).toEqual([by]);
 await expect(readSeasonRetention(db,[{...by,seasonId:'unknown'}] as any)).rejects.toMatchObject({status:409});
});

test.each(['by',' BY','BY ','BY\n','B','B!','B'.repeat(33),null,12])('rejects malformed series %p without querying',async seriesCode=>{
 const db:any={$queryRaw:jest.fn<any>().mockResolvedValue([])};
 await expect(readSeasonRetention(db,[{seasonId:'fixture',seriesCode,year:2027,participantIds:[]}] as any)).rejects.toMatchObject({status:400});
 expect(db.$queryRaw).not.toHaveBeenCalled();
});
