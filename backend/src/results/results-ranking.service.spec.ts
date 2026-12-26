import { jest } from '@jest/globals';
import { ResultsRankingService } from './results-ranking.service';

const stageId='c510f672-79f7-44eb-8173-2a8ff94b1c0e';
const seasonId='4a511f74-f71e-46ae-a3ae-741ec732a91d';
const bannedId='ce278a77-7ce6-4d93-b9c3-b9ab83d1ebd0';
const otherId='cd1a47eb-8924-4e56-a14f-683f72268fb8';
const classId='class-1';
const originalMode=process.env.USD_VENUE_LAN_MODE;

describe('ResultsRankingService – serialized ranking and venue bans',()=>{
 let tx:any,prisma:any,service:ResultsRankingService;
 beforeEach(()=>{
  delete process.env.USD_VENUE_LAN_MODE;
  tx={
   $executeRaw:jest.fn().mockResolvedValue(0 as never),
   stageClass:{findUnique:jest.fn().mockResolvedValue({class:{name:'Limited 2.0',direction:{name:'SPL'}}} as never)},
   stage:{findUnique:jest.fn().mockResolvedValue({id:stageId,seasonId} as never)},
   disqualification:{findMany:jest.fn().mockResolvedValue([{participantId:bannedId}] as never)},
   siteSettings:{findUnique:jest.fn().mockResolvedValue({registration:{venueDisqualificationSnapshot:{stageId,generatedAt:new Date().toISOString(),records:[]}}} as never)},
   registrationClass:{findMany:jest.fn().mockResolvedValue([{id:'rc-1'},{id:'rc-2'}] as never)},
   result:{findMany:jest.fn().mockResolvedValueOnce([
    {id:'r-1',registration:{participantId:bannedId}}, {id:'r-2',registration:{participantId:otherId}},
   ] as never).mockResolvedValue([] as never),updateMany:jest.fn(),update:jest.fn()},
  };
  prisma={$transaction:jest.fn().mockImplementation((callback:any)=>callback(tx))};
  service=new ResultsRankingService(prisma);
 });
 afterAll(()=>{if(originalMode===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=originalMode;});

 it('waits for the stage/class transaction lock before taking any ranking snapshot',async()=>{
  let release!:()=>void;
  tx.$executeRaw.mockImplementationOnce(()=>new Promise<void>(resolve=>{release=resolve;}));
  const pending=service.recalculateByStageClass(stageId,classId);
  expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  const [sql,...args]=tx.$executeRaw.mock.calls[0];
  expect(sql.join('')).toMatch(/pg_advisory_xact_lock\(hashtext\(/);
  expect(args).toEqual(['usd-result-rank:'+stageId,classId]);
  expect(tx.stageClass.findUnique).not.toHaveBeenCalled();
  expect(tx.result.findMany).not.toHaveBeenCalled();
  expect(tx.result.updateMany).not.toHaveBeenCalled();
  release(); await pending;
  expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function),{isolationLevel:'ReadCommitted'});
  expect(tx.result.update).toHaveBeenCalledWith({where:{id:'r-2'},data:{place:1}});
  expect(tx.result.update).toHaveBeenCalledTimes(1);
 });

 it('uses the signed venue-ban snapshot, not empty/missing local disciplinary rows',async()=>{
  process.env.USD_VENUE_LAN_MODE='true';
  tx.siteSettings.findUnique.mockResolvedValue({registration:{venueDisqualificationSnapshot:{stageId,generatedAt:new Date().toISOString(),records:[
   {id:'34a51ce8-dd51-4d58-b416-6b13b06937bd',participantId:bannedId,scope:'STAGE',stageId,seasonId:null},
   {id:'821f28ea-f0c2-4e05-b2a5-98e209542da2',participantId:bannedId,scope:'FORMAT',stageId:null,seasonId:null},
  ]}}});
  await service.recalculateByStageClass(stageId,classId);
  expect(tx.disqualification.findMany).not.toHaveBeenCalled();
  expect(tx.result.updateMany).toHaveBeenCalledTimes(1);
  expect(tx.result.update).toHaveBeenCalledTimes(1);
  expect(tx.result.update).toHaveBeenCalledWith({where:{id:'r-2'},data:{place:1}});
  expect(tx.result.findMany.mock.calls[1][0].where.registration.participantId.notIn).toEqual([bannedId]);
 });

 it('refuses to mutate places when venue-ban evidence is stale or missing',async()=>{
  process.env.USD_VENUE_LAN_MODE='true';
  for(const entry of [undefined,{stageId,generatedAt:new Date(Date.now()-73*3600000).toISOString(),records:[]}] ){
   tx.siteSettings.findUnique.mockResolvedValue({registration:{venueDisqualificationSnapshot:entry}});
   await expect(service.recalculateByStageClass(stageId,classId)).rejects.toThrow('Список дисквалификаций площадки не подтверждён');
  }
  expect(tx.result.findMany).not.toHaveBeenCalled();
  expect(tx.result.updateMany).not.toHaveBeenCalled();
  expect(tx.result.update).not.toHaveBeenCalled();
 });

 it('preserves imported BassRace places and only filters the disciplinary list',async()=>{
  tx.stageClass.findUnique.mockResolvedValue({class:{name:'BassRace 129.9',direction:{name:'BassRace'}}});
  await service.recalculateByStageClass(stageId,classId);
  expect(tx.result.findMany.mock.calls[0][0].where.registration.participantId.notIn).toEqual([bannedId]);
  expect(tx.result.updateMany).not.toHaveBeenCalled();
  expect(tx.result.update).not.toHaveBeenCalled();
 });
});
