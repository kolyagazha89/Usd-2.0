import {jest} from '@jest/globals';
import {ConflictException,NotFoundException} from '@nestjs/common';
import {AudioToolsService} from './audio-tools.service';

const actor={sub:'u1',role:'PARTICIPANT'} as const;
const requestKey='70977bdd-e664-4d02-9821-7afa7f0a2299';
const inputs={outputWatts:1000,voltage:12.5,efficiencyPct:80,runHours:0.5};
const payload={requestKey,title:'Питание системы',kind:'energy',inputs};

function fixture(){
 const tx={
  siteSettings:{findUnique:jest.fn<any>().mockResolvedValue(null)},
  car:{findFirst:jest.fn<any>().mockResolvedValue({id:'c1',participantId:'p1'})},
  garageCalculation:{createMany:jest.fn<any>().mockResolvedValue({count:1}),
   findFirst:jest.fn<any>(),updateMany:jest.fn<any>().mockResolvedValue({count:1}),
   findFirstOrThrow:jest.fn<any>().mockResolvedValue({id:'a1',title:payload.title}),findMany:jest.fn<any>().mockResolvedValue([]),
   deleteMany:jest.fn<any>().mockResolvedValue({count:1})},
 };
 const db={...tx,$transaction:jest.fn<any>().mockImplementation(async fn=>fn(tx))};
 return {tx,service:new AudioToolsService(db as any)};
}
beforeEach(()=>{process.env.USD_AUDIO_TOOLS_ENABLED='true'});
afterEach(()=>{delete process.env.USD_AUDIO_TOOLS_ENABLED;delete process.env.USD_VENUE_LAN_MODE});

test('saves server-computed outputs and uses the account/car receipt for retries, not supplied outputs',async()=>{
 const {tx,service}=fixture();
 await expect(service.save(actor,'c1',{...payload,output:{energyWh:999}} as any)).resolves.toMatchObject({id:'a1'});
 expect(tx.garageCalculation.createMany).toHaveBeenCalledWith({skipDuplicates:true,data:[
  expect.objectContaining({carId:'c1',ownerUserId:'u1',ownerParticipantId:'p1',requestKey,formulaVersion:'usd-audio-v1',
   input:inputs,output:{inputWatts:1250,currentAmps:100,energyWh:625,chargeAh:50}}),
 ]});
});

test('one user cannot see or save calculations against a foreign car',async()=>{
 const {tx,service}=fixture();
 tx.car.findFirst.mockResolvedValue(null);
 await expect(service.list(actor,'other')).rejects.toBeInstanceOf(NotFoundException);
 await expect(service.save(actor,'other',payload)).rejects.toBeInstanceOf(NotFoundException);
 expect(tx.car.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({id:'other',isActive:true,
  participant:{mergeAsSource:null,user:{id:'u1',isActive:true}}})}));
 expect(tx.garageCalculation.createMany).not.toHaveBeenCalled();
 expect(tx.garageCalculation.findMany).not.toHaveBeenCalled();
});

test('tool and private list are unavailable to LAN stage computers',async()=>{
 const {tx,service}=fixture();
 process.env.USD_VENUE_LAN_MODE='true';
 await expect(service.calculate('energy',inputs)).rejects.toThrow(NotFoundException);
 await expect(service.list(actor,'c1')).resolves.toMatchObject({enabled:false});
 expect(tx.car.findFirst).not.toHaveBeenCalled();
});

test('removal is scoped to the current owner and cannot touch another calculation',async()=>{
 const {tx,service}=fixture();
 await expect(service.remove(actor,'c1','a1')).resolves.toEqual({removed:true});
 expect(tx.garageCalculation.deleteMany).toHaveBeenCalledWith({where:{id:'a1',carId:'c1',ownerUserId:'u1',ownerParticipantId:'p1'}});
});

const original={id:'a1',kind:'energy',title:payload.title,formulaVersion:'usd-audio-v1',input:inputs,
 output:{inputWatts:1250,currentAmps:100,energyWh:625,chargeAh:50},assumption:'continuous-output',createdAt:new Date('2026-12-15T00:00:00Z')};

test('reopens the input snapshot, edits the same calculation, and treats a repeated save as a no-op',async()=>{
 const {tx,service}=fixture();
 tx.garageCalculation.findFirst.mockResolvedValue(original);
 const snapshot=await service.get(actor,'c1','a1');
 expect(snapshot).toMatchObject({id:'a1',input:inputs,editable:true,revision:expect.stringMatching(/^[a-f0-9]{64}$/)});
 const data={kind:'energy',title:'Питание системы 2',inputs:{...inputs,voltage:10},revision:snapshot.revision};
 const saved=await service.update(actor,'c1','a1',data);
 expect(saved).toMatchObject({id:'a1',input:data.inputs,output:{currentAmps:125},editable:true});
 expect(saved.revision).not.toBe(snapshot.revision);
 expect(tx.garageCalculation.updateMany).toHaveBeenLastCalledWith({
  where:expect.objectContaining({id:'a1',carId:'c1',ownerUserId:'u1',ownerParticipantId:'p1',input:{equals:inputs}}),
  data:expect.objectContaining({title:data.title,input:data.inputs,output:{inputWatts:1250,currentAmps:125,energyWh:625,chargeAh:62.5}}),
 });
 expect(tx.garageCalculation.createMany).not.toHaveBeenCalled();
 tx.garageCalculation.findFirst.mockResolvedValue(saved);
 await expect(service.update(actor,'c1','a1',data)).resolves.toMatchObject({revision:saved.revision});
 expect(tx.garageCalculation.updateMany).toHaveBeenCalledTimes(1);
});

test('rejects unknown old inputs, changing calculation type, concurrent edits and moving a calculation to another car',async()=>{
 const {tx,service}=fixture();
 tx.garageCalculation.findFirst.mockResolvedValue({...original,input:{}});
 const legacy=await service.get(actor,'c1','a1');
 expect(legacy.editable).toBe(false);
 const data={kind:'energy',title:payload.title,inputs:{...inputs,voltage:10},revision:legacy.revision};
 await expect(service.update(actor,'c1','a1',data)).rejects.toBeInstanceOf(ConflictException);
 tx.garageCalculation.findFirst.mockResolvedValue(original);
 const snapshot=await service.get(actor,'c1','a1');
 await expect(service.update(actor,'c1','a1',{...data,revision:snapshot.revision,kind:'port'})).rejects.toBeInstanceOf(ConflictException);
 await expect(service.update(actor,'c1','a1',data)).rejects.toBeInstanceOf(ConflictException);
 tx.garageCalculation.updateMany.mockResolvedValue({count:0});
 await expect(service.update(actor,'c1','a1',{...data,revision:snapshot.revision})).rejects.toBeInstanceOf(ConflictException);
 expect(tx.garageCalculation.updateMany).toHaveBeenCalledTimes(1);
 tx.garageCalculation.findFirst.mockResolvedValue(null);
 await expect(service.get(actor,'c2','a1')).rejects.toBeInstanceOf(NotFoundException);
 await expect(service.update(actor,'c2','a1',data)).rejects.toBeInstanceOf(NotFoundException);
 expect(tx.garageCalculation.createMany).not.toHaveBeenCalled();
});

test('reading or updating a calculation cannot bypass the existing feature switch',async()=>{
 const {tx,service}=fixture();
 process.env.USD_VENUE_LAN_MODE='true';
 await expect(service.get(actor,'c1','a1')).rejects.toBeInstanceOf(NotFoundException);
 await expect(service.update(actor,'c1','a1',{...payload,revision:'a'.repeat(64)})).rejects.toBeInstanceOf(NotFoundException);
 expect(tx.garageCalculation.findFirst).not.toHaveBeenCalled();
});

test('only the private detail query adds enough context to tell two identical cars apart',async()=>{
 const {tx,service}=fixture();
 const car={id:'c1',brand:'Lada',model:'Kalina',registrationNumber:'А111АА72'};
 tx.garageCalculation.findFirst.mockResolvedValue({...original,car});
 const saved=await service.get(actor,'c1','a1');
 expect(saved).toMatchObject({car});
 expect(tx.garageCalculation.findFirst).toHaveBeenCalledWith({
  where:{carId:'c1',ownerUserId:'u1',ownerParticipantId:'p1',id:'a1'},
  select:expect.objectContaining({car:{select:{id:true,brand:true,model:true,registrationNumber:true}}}),
 });
 await service.list(actor,'c1');
 expect(tx.garageCalculation.findMany.mock.calls[0][0].select).not.toHaveProperty('car');
});
