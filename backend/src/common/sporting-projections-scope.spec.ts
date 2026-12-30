import {jest} from '@jest/globals';
import {SportAchievementsService} from '../sport-achievements/sport-achievements.service';
import {seasonFinalSource} from '../sport-achievements/season-final-source';
import {SeasonClassificationsService} from '../sport-achievements/season-classifications.service';
import {readSeasonRetention} from '../statistics/season-retention';
import {StatisticsService} from '../statistics/statistics.service';

const seasons=[{year:2026,seriesCode:'RU',hostCountryCode:'KZ'}, {year:2025,seriesCode:null,hostCountryCode:null}, {year:2027,seriesCode:'KZ',hostCountryCode:'RU'}, {year:2028,seriesCode:'INT',hostCountryCode:'RU'}];
const ru={OR:[{seriesCode:'RU'},{seriesCode:null}]};
function matched(where:any,row:any){return !where?.OR||where.OR.some((term:any)=>term.seriesCode===row.seriesCode);}

describe('RU sporting projections',()=>{
 it('filters years by sporting series, not host, while retaining legacy null',async()=>{
  const prisma:any={season:{findMany:jest.fn<any>().mockImplementation(async ({where}:any)=>seasons.filter(row=>matched(where,row)))},class:{findMany:jest.fn<any>().mockResolvedValue([])}};
  expect((await new SportAchievementsService(prisma).filters()).years).toEqual([2026,2025]);
 });
 it('rejects explicit unavailable series',async()=>{
  await expect(new SportAchievementsService({} as any).list({scope:'KZ'})).rejects.toMatchObject({status:404});
 });
 it('filters verified podium and record SQL before aggregation',async()=>{
  const service:any=new SportAchievementsService({class:{findMany:async()=>[]}} as any);
  const sql=await service.officialAwards({},null,[],true);
  expect(sql.sql).toMatch(/s\."seriesCode"\s*=\s*'RU'\s+OR\s+s\."seriesCode"\s+IS NULL/i);
  expect(sql.sql).toContain('m."seasonId"');
 });
 it('filters automatic titles and prior-season retention SQL',async()=>{
  expect(seasonFinalSource(null,null,null).sql).toContain('s."seriesCode"');
  const db:any={$queryRaw:jest.fn<any>().mockResolvedValue([{seasonId:'fixture',seriesCode:'RU',year:2026,priorStageCount:0,priorStagesWithResults:0,returningAthletes:0}])};
  await readSeasonRetention(db,[{seasonId:'fixture',seriesCode:'RU',year:2026,participantIds:[]}]);
  expect(db.$queryRaw.mock.calls[0][0].join('')).toContain('s."seriesCode"');
 });
 it('rejects direct foreign classification history before reading audit',async()=>{
  const db:any={seasonClassification:{findUnique:jest.fn<any>().mockImplementation(async ({where}:any)=>where.season?.OR?null:{id:'foreign'})},auditLog:{findMany:jest.fn<any>().mockResolvedValue([])}};
  await expect(new SeasonClassificationsService(db).history({role:'ADMIN'} as any,'foreign')).rejects.toMatchObject({status:404});
  expect(db.auditLog.findMany).not.toHaveBeenCalled();
 });
 it('scopes result query without replacing historical verification policy',async()=>{
  const db:any={result:{findMany:jest.fn<any>().mockResolvedValue([])}};
  await (new StatisticsService(db) as any).loadResults({registration:{stage:{seasonId:'id'}}});
  const where=db.result.findMany.mock.calls[0][0].where;
  expect(where.AND).toEqual(expect.arrayContaining([expect.objectContaining({registration:{stage:{season:ru}}})]));
  expect(where.registration.stage.seasonId).toBe('id');
  expect(where.OR).toEqual([{isHistorical:false},{isHistorical:true,verificationStatus:'VERIFIED'}]);
 });
});
