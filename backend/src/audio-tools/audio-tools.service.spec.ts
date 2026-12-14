import {jest} from '@jest/globals';
import {NotFoundException} from '@nestjs/common';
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
