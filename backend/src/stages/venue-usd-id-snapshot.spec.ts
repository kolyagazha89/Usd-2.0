import {jest} from '@jest/globals';
import {InspectionsService} from '../inspections/inspections.service';
import {readVenueUsdId,venueUsdIdDigest} from './venue-usd-id-snapshot';

const stage='8c6e4457-258b-4955-aca9-6d3bc5fdac5c',other='6ebe99f2-4cf6-478f-98b7-dc594c083bfe',participantId='8a0f712f-f67c-40ea-9bbf-c3bff3a976da';
const token='9'.repeat(48),now=Date.parse('2026-12-22T13:00:00Z'),digest=venueUsdIdDigest(stage,token);
const snapshot={stageId:stage,packageSha256:'d'.repeat(64),generatedAt:new Date(now-60000).toISOString(),
 expiresAt:new Date(now+60000).toISOString(),entries:{[digest]:participantId}};
const dbFor=(record:unknown=snapshot,current=stage)=>({
 $queryRaw:jest.fn<() => Promise<Array<{stageId:string}>>>().mockResolvedValue([{stageId:current}]),
 stage:{findUnique:jest.fn<() => Promise<any>>().mockResolvedValue({id:stage})},
 siteSettings:{findUnique:jest.fn<() => Promise<any>>().mockResolvedValue({registration:{venueUsdIdSnapshot:record}})},
 auditLog:{findFirst:jest.fn<() => Promise<any>>().mockResolvedValue({id:'local-receipt'})},
 participant:{findUnique:jest.fn<() => Promise<any>>().mockResolvedValue({
  id:participantId,firstName:'Иван',lastName:'Тестовый',mergeAsSource:null,
  registrations:[{id:'one-reg',stageId:stage}],
 })},
});

describe('installed sports-only USD ID on a LAN without Internet',()=>{
 it('queries only the local active stage and stage-scoped digest; no other raw locator resolves',async()=>{
  const db=dbFor();
  expect(digest).not.toBe(venueUsdIdDigest(other,token));
  await expect(readVenueUsdId(db as any,stage,token,now)).resolves.toBe(participantId);
  await expect(readVenueUsdId(db as any,stage,'a'.repeat(48),now)).resolves.toBeNull();
  await expect(readVenueUsdId(db as any,other,token,now)).resolves.toBeNull();
  await expect(readVenueUsdId(db as any,stage,token+'#market-pickup='+'A'.repeat(43),now)).resolves.toBeNull();
  expect(JSON.stringify(db.siteSettings.findUnique.mock.calls)).not.toContain(token);
  expect(db.auditLog.findFirst).toHaveBeenLastCalledWith({where:{
   entity:'Stage',entityId:stage,action:{in:['VENUE_STAGE_PACKAGE_IMPORTED','VENUE_PARTICIPANT_DIRECTORY_IMPORTED']},
   AND:[
    {metadata:{path:['sha256'],equals:snapshot.packageSha256}},
    {metadata:{path:['venueUsdIdGeneratedAt'],equals:snapshot.generatedAt}},
    {metadata:{path:['venueUsdIdExpiresAt'],equals:snapshot.expiresAt}},
   ],
  },select:{id:true}});
 });
 it('older packages and missing, expired, malformed or wrong-stage indices fail closed',async()=>{
  for(const record of [null,{}, {...snapshot,entries:{}},{...snapshot,entries:null},{...snapshot,packageSha256:undefined},{...snapshot,generatedAt:'malformed'},
     {...snapshot,stageId:other},{...snapshot,expiresAt:new Date(now).toISOString()},
     {...snapshot,generatedAt:new Date(now+400_000).toISOString()},
     {...snapshot,expiresAt:new Date(now+73*3600000).toISOString()}]){
   await expect(readVenueUsdId(dbFor(record) as any,stage,token,now)).resolves.toBeNull();
  }
  await expect(readVenueUsdId(dbFor(snapshot,other) as any,stage,token,now)).resolves.toBeNull();
  const notInstalled=dbFor();
  notInstalled.auditLog.findFirst.mockResolvedValueOnce(null);
  await expect(readVenueUsdId(notInstalled as any,stage,token,now)).resolves.toBeNull();
 });
 it('resolves currently active local registration by ID, never by the raw token, or any internet lookup',async()=>{
  const mode=process.env.USD_VENUE_LAN_MODE,pinned=process.env.VENUE_STAGE_ID;
  process.env.USD_VENUE_LAN_MODE='true';process.env.VENUE_STAGE_ID=stage;
  jest.useFakeTimers({now});
  try{
   const db=dbFor(),service=new InspectionsService(db as any);
   await expect(service.resolveUsdId(token)).resolves.toMatchObject({id:participantId,registrations:[{id:'one-reg',stageId:stage}]});
   expect(db.participant.findUnique).toHaveBeenLastCalledWith({
    where:{id:participantId},select:expect.objectContaining({registrations:expect.objectContaining({
     where:{status:'ACTIVE',stageId:stage,stage:{isDeleted:false},AND:[{stage:{id:stage,season:{OR:[{seriesCode:'RU'},{seriesCode:null}]}}}]},
    })}),
   });
   await expect(service.resolveUsdId(token,other)).rejects.toMatchObject({status:404});
   db.participant.findUnique.mockResolvedValueOnce({id:participantId,registrations:[]});
   await expect(service.resolveUsdId(token,stage)).rejects.toMatchObject({status:404});
   const stale=dbFor(null);
   await expect(new InspectionsService(stale as any).resolveUsdId(token,stage)).rejects.toMatchObject({status:404});
   expect(stale.participant.findUnique).not.toHaveBeenCalled();
  }finally{
   jest.useRealTimers();
   if(mode===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=mode;
   if(pinned===undefined)delete process.env.VENUE_STAGE_ID;else process.env.VENUE_STAGE_ID=pinned;
  }
 });
});
