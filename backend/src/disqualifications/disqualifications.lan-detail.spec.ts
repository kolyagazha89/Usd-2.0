import {jest} from '@jest/globals';
import {DisqualificationsService} from './disqualifications.service';
const stageId='c510f672-79f7-44eb-8173-2a8ff94b1c0e',seasonId='d510f672-79f7-44eb-8173-2a8ff94b1c0e',participantId='e510f672-79f7-44eb-8173-2a8ff94b1c0e',banId='a510f672-79f7-44eb-8173-2a8ff94b1c0e';
const record={id:banId,participantId,scope:'FORMAT',stageId:null,seasonId:null};
function fixture(records:unknown=[record]){const db:any={$queryRaw:jest.fn<any>().mockResolvedValue([{stageId}]),stage:{findUnique:jest.fn<any>().mockResolvedValue({id:stageId,seasonId,stageNumber:1,name:'Venue',city:'Тюмень',season:{id:seasonId,name:'Season',year:2026,seriesCode:null}})},siteSettings:{findUnique:jest.fn<any>().mockResolvedValue({registration:{venueDisqualificationSnapshot:{stageId,generatedAt:new Date().toISOString(),records}}})},participant:{findMany:jest.fn<any>().mockResolvedValue([{id:participantId,firstName:'Synthetic',lastName:'Fixture'}])},disqualification:{findUnique:jest.fn<any>().mockResolvedValue({...record,reason:'private reason',issuedByUser:{name:'private issuer'}})}};return {db,service:new DisqualificationsService(db,{} as any)};}
describe('LAN direct signed disciplinary detail',()=>{
 const mode=process.env.USD_VENUE_LAN_MODE,active=process.env.VENUE_STAGE_ID;
 beforeEach(()=>{process.env.USD_VENUE_LAN_MODE='true';process.env.VENUE_STAGE_ID=stageId;});
 afterEach(()=>{if(mode===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=mode;if(active===undefined)delete process.env.VENUE_STAGE_ID;else process.env.VENUE_STAGE_ID=active;});
 it('uses the same sanitized signed snapshot as list, never ordinary local detail',async()=>{
  const {service,db}=fixture();const detail=await service.findOne(banId);const list=await service.findAll();
  expect(detail).toEqual(list[0]);expect(JSON.stringify(detail)).not.toContain('private reason');expect(JSON.stringify(detail)).not.toContain('private issuer');
  expect(db.disqualification.findUnique).not.toHaveBeenCalled();expect(db.$queryRaw).toHaveBeenCalled();
 });
 it('rejects mismatched active pointer, missing signed ban or unknown ID without local fallback',async()=>{
  const {service,db}=fixture();db.$queryRaw.mockResolvedValueOnce([{stageId:'different'}]);
  await expect(service.findOne(banId)).rejects.toMatchObject({status:503});
  db.siteSettings.findUnique.mockResolvedValueOnce({registration:{}});
  await expect(service.findOne(banId)).rejects.toMatchObject({status:503});
  await expect(service.findOne('different-ban')).rejects.toMatchObject({status:404});
  expect(db.disqualification.findUnique).not.toHaveBeenCalled();
 });
});
