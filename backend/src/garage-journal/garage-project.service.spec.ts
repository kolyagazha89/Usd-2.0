import {jest} from '@jest/globals';
import {BadRequestException,ConflictException,NotFoundException} from '@nestjs/common';
import {GarageProjectService} from './garage-project.service';

const actor={sub:'u1',role:'PARTICIPANT'} as const;
const record={id:'step-1',title:'Новый короб',happenedOn:'2026-12-13',note:'',version:2,
 beforeVersionId:'old',afterVersionId:'new',beforeVersionLabel:'SPL · версия 1',afterVersionLabel:'SPL · версия 2',
 beforeRead:null,afterRead:null};
const input={title:'Новый короб',happenedOn:'2026-12-13',beforeVersionId:'old',afterVersionId:'new'};
const requestKey='fcf68655-60d0-44d2-8c43-3bc1c9f8d195';
function fixture(){
 const tx={
  car:{findFirst:jest.fn<any>().mockResolvedValue({participantId:'owner'})},
  carConfigurationVersion:{findMany:jest.fn<any>().mockResolvedValue([
   {id:'old',version:1,configuration:{id:'spl',name:'SPL'}},
   {id:'new',version:2,configuration:{id:'spl',name:'SPL'}},
  ])},
  garageProjectStep:{findMany:jest.fn<any>().mockResolvedValue([record]),findFirst:jest.fn<any>().mockResolvedValue(record),
   createMany:jest.fn<any>().mockResolvedValue({count:1}),updateMany:jest.fn<any>().mockResolvedValue({count:1})},
 };
 const db={...tx,$transaction:jest.fn<any>().mockImplementation(async run=>run(tx))};
 const journal={enabled:jest.fn<any>().mockResolvedValue(true)};
 return {tx,journal,service:new GarageProjectService(db as any,journal as any)};
}

test('lists only current owner steps even when a car itself is private',async()=>{
 const {tx,service}=fixture();
 await expect(service.list(actor,'car')).resolves.toMatchObject({enabled:true,items:[{id:'step-1'}]});
 expect(tx.car.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{
  id:'car',isActive:true,participant:{mergeAsSource:null,user:{id:actor.sub,isActive:true}},
 }}));
 expect(tx.garageProjectStep.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{carId:'car',ownerParticipantId:'owner',ownerUserId:actor.sub}}));
 tx.car.findFirst.mockResolvedValueOnce(null);
 await expect(service.list(actor,'car')).rejects.toBeInstanceOf(NotFoundException);
});

test('writes a scoped idempotent step with labels from saved versions, not user input',async()=>{
 const {tx,service}=fixture();
 tx.garageProjectStep.findFirst.mockResolvedValueOnce(null);
 await expect(service.create(actor,'car',{...input,requestKey})).resolves.toMatchObject({id:'step-1'});
 expect(tx.carConfigurationVersion.findMany).toHaveBeenCalledWith(expect.objectContaining({
  where:expect.objectContaining({id:{in:['old','new']},configuration:{carId:'car'}}),
 }));
 expect(tx.garageProjectStep.createMany).toHaveBeenCalledWith(expect.objectContaining({skipDuplicates:true,data:[
  expect.objectContaining({carId:'car',ownerParticipantId:'owner',requestKey,afterVersionLabel:'SPL · версия 2'}),
 ]}));
});

test('does not write when either referenced version is not from this car',async()=>{
 const {tx,service}=fixture();
 tx.carConfigurationVersion.findMany.mockResolvedValueOnce([]);
 tx.garageProjectStep.findFirst.mockResolvedValueOnce(null);
 await expect(service.create(actor,'car',{...input,requestKey})).rejects.toBeInstanceOf(BadRequestException);
 expect(tx.garageProjectStep.createMany).not.toHaveBeenCalled();
});

test('does not overwrite a newer edit',async()=>{
 const {tx,service}=fixture();
 tx.garageProjectStep.updateMany.mockResolvedValueOnce({count:0});
 await expect(service.update(actor,'car','step-1',{...input,version:2})).rejects.toBeInstanceOf(ConflictException);
 expect(tx.garageProjectStep.updateMany).toHaveBeenCalledWith(expect.objectContaining({
  where:{id:'step-1',carId:'car',ownerParticipantId:'owner',ownerUserId:actor.sub,version:2},data:expect.objectContaining({version:{increment:1}}),
 }));
});

test('offers all saved versions, including archived assemblies, without equipment or other private records',async()=>{
 const {tx,service}=fixture();
 await expect(service.versions(actor,'car')).resolves.toEqual({enabled:true,items:[
  {id:'old',label:'SPL · версия 1'},{id:'new',label:'SPL · версия 2'},
 ],hasMore:false});
 expect(tx.carConfigurationVersion.findMany).toHaveBeenCalledWith(expect.objectContaining({
  where:expect.objectContaining({configuration:{carId:'car'}}),
  select:{id:true,version:true,configuration:{select:{name:true}}},
 }));
});

test('a disabled journal blocks project reads and writes before looking up the car',async()=>{
 const {tx,journal,service}=fixture();
 journal.enabled.mockResolvedValue(false);
 await expect(service.list(actor,'car')).resolves.toMatchObject({enabled:false});
 await expect(service.versions(actor,'car')).resolves.toMatchObject({enabled:false});
 await expect(service.create(actor,'car',{...input,requestKey})).rejects.toBeInstanceOf(NotFoundException);
 expect(tx.car.findFirst).not.toHaveBeenCalled();
});
