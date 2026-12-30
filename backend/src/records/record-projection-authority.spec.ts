import {jest} from '@jest/globals';
import {isProvenRussianRecord,filterEmbeddedRussianRecords} from './record-series-provenance';
import {RecordsService} from './records.service';
import {RecordsController} from './records.controller';
const source=(id='one',series:string|null='RU')=>{
 const season={id:'season-'+id,seriesCode:series},stage={id:'stage-'+id,seasonId:season.id,season};
 const registration={id:'reg-'+id,stageId:stage.id,participantId:'person-'+id,carId:'car-'+id,stage,participant:{id:'person-'+id},car:{id:'car-'+id}};
 const number={id:'number-'+id,registrationId:registration.id,stageId:stage.id};
 const registrationClass={id:'rc-'+id,registrationId:registration.id,classId:'class',numberId:number.id,number,class:{id:'class'}};
 const result={id:'result-'+id,registrationId:registration.id,registrationClassId:registrationClass.id,registration,registrationClass};
 return {id,resultId:result.id,classId:'class',seriesCode:series,stageId:stage.id,seasonId:season.id,participantId:registration.participantId,carId:registration.carId,stage,result,isCurrent:true};
};
it('fails closed on exact same-series number and denormalized owner mismatches',()=>{
 const row=source();expect(isProvenRussianRecord(row)).toBe(true);
 const badNumber=source();badNumber.result.registrationClass.number.registrationId='other';
 const badStage=source();badStage.result.registrationClass.number.stageId='other';
 const badNumberId=source();badNumberId.result.registrationClass.number.id='other';
 const badEntry=source();badEntry.result.registrationClassId='other';
 for(const item of [badNumber,badStage,badNumberId,badEntry,{...row,participantId:'other'},{...row,carId:'other'}])expect(isProvenRussianRecord(item)).toBe(false);
});
it('prevents embedded result cards from returning contradictory owner/car and number records',()=>{
 const row=source(); const valid={resultId:row.resultId,seriesCode:row.seriesCode,stageId:row.stageId,seasonId:row.seasonId,classId:row.classId,participantId:row.participantId,carId:row.carId};
 const dto={...row.result,records:[valid,{...valid,participantId:'other'},{...valid,carId:'other'}]};
 expect(filterEmbeddedRussianRecords(dto)).toEqual([valid]);
 expect(filterEmbeddedRussianRecords({...dto,registrationClass:{...dto.registrationClass,number:{...dto.registrationClass.number,stageId:'other'}}})).toEqual([]);
});
it('ordinary admin list never mixes a foreign row, but preserves provably Russian detached stage history',async()=>{
 const good=source(),legacy=source('legacy',null),foreign=source('foreign','KZ'),wrong={...good,id:'wrong',participantId:'other'},detached={...legacy,id:'detached',resultId:null,result:null};
 const unproven={...detached,id:'unproven',stageId:null,stage:null,seasonId:null};
 const db:any={record:{findMany:jest.fn<any>().mockResolvedValue([good,legacy,foreign,wrong,detached,unproven])}};
 const service=new RecordsService(db),controller=new RecordsController(service);
 expect((await service.findCurrentAdmin()).map(row=>row.id)).toEqual(['one','legacy','detached']);
 expect((await service.findAllAdmin()).map(row=>row.id)).toEqual(['one','legacy','detached']);
 db.record.findMany.mockClear();
 await expect((controller.findCurrentAdmin as any)({scope:'KZ'})).rejects.toMatchObject({status:404});
 expect(db.record.findMany).not.toHaveBeenCalled();
});

it('forensic reader is central permanent ADMIN only, verified against fresh authority',async()=>{
 const foreign=source('foreign','KZ'),tx:any={user:{findUnique:jest.fn<any>().mockResolvedValue({role:'ADMIN',sportAuthorityMode:'LEGACY_RU',isActive:true,emailVerifiedAt:new Date()})},record:{findMany:jest.fn<any>().mockResolvedValue([foreign])}};
 const db:any={$transaction:jest.fn<any>().mockImplementation(async fn=>fn(tx))};
 const svc=new RecordsService(db);
 await expect(svc.findForensicAdmin({user:{sub:'actor',role:'PARTICIPANT',customRoleId:'records'}} as any)).rejects.toMatchObject({status:403});
 expect(db.$transaction).not.toHaveBeenCalled();
 tx.user.findUnique.mockResolvedValueOnce({role:'ADMIN',sportAuthorityMode:'SCOPED',isActive:true,emailVerifiedAt:new Date()});
 await expect(svc.findForensicAdmin({user:{sub:'actor',role:'ADMIN'}} as any)).rejects.toMatchObject({status:403});
 expect(tx.record.findMany).not.toHaveBeenCalled();
 await expect(svc.findForensicAdmin({user:{sub:'actor',role:'ADMIN'}} as any)).resolves.toEqual([foreign]);
});
