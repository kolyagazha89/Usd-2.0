import {jest} from '@jest/globals';
import {HistoryService} from './history.service';

describe('participant history excludes archived imported vehicles without losing results',()=>{
 it('omits hidden cars from participant garage and redacts historic registration details',async()=>{
  const prisma:any={
   participant:{findUnique:jest.fn<any>().mockResolvedValue({id:'person',firstName:'Иван',lastName:'Иванов',cars:[]})},
   registration:{findMany:jest.fn<any>().mockResolvedValue([{
    id:'registration-2019',participantNumber:14,status:'ACTIVE',stageId:'2019-final',
    car:{id:'imported-old',brand:'Старый импорт',model:'Архивная',isActive:false,
     registrationNumber:'А123ВС77',registrationCountry:'RU',photoUrl:'/cars/old.jpg',color:'чёрный'},
    results:[{id:'result-2019',value:165.2,place:1}],
   }])},
   record:{findMany:jest.fn<any>().mockResolvedValue([{id:'record-2019',value:165.2,isCurrent:true}])},
  };
  const proof=jest.fn<any>().mockResolvedValue([{id:'record-2019'}]);
  prisma.$transaction=jest.fn<any>().mockImplementation(async fn=>fn({...prisma,$queryRaw:proof}));
  const service=new HistoryService(prisma);
  const history=await service.getParticipantHistory('person','ADMIN');
  expect(prisma.participant.findUnique).toHaveBeenCalledWith(expect.objectContaining({
   select:expect.objectContaining({cars:expect.objectContaining({where:{isActive:true}})}),
  }));
  expect(prisma.registration.findMany.mock.calls[0][0].select.car.select.isActive).toBe(true);
  expect(history.cars).toEqual([]);
  expect(history.registrations[0].car).toMatchObject({
   id:'imported-old',brand:'Автомобиль скрыт',registrationNumber:null,photoUrl:null,
  });
  expect(history.registrations[0].results).toEqual([{id:'result-2019',value:165.2,place:1}]);
  expect(history.records[0].id).toBe('record-2019');
  expect(prisma.record.findMany.mock.calls[0][0].where).toEqual({participantId:'person',id:{in:['record-2019']}});
  expect(proof.mock.calls[0][0].sql).toContain('rn."registrationId"=reg.id');
  expect(prisma.$transaction.mock.calls[0][1]).toEqual({isolationLevel:'RepeatableRead'});
 });
 it('distinguishes entry-day placeholders from real partial equipment and preserves later evidence and results', async () => {
  const later = { versionId:'documented', version:2, configurationName:'Городская' };
  const common = { source:'ON_SITE', configurationVersionId:'technical-id', results:[{id:'measured'}] };
  const snapshot = {configurationPending:true, configurationId:'internal', version:1,
   additionalDescription:'USD_ON_SITE_DRAFT_PENDING',postStageCompletion:later};
  const real = {...common, configurationVersionId:'selected', configurationSnapshot:{
   configurationPending:true,configurationId:'selected',deferredEquipmentZones:['FRONT'],version:1,
   audioComponents:[{type:'SUBWOOFER'}]}};
  const prisma:any={participant:{findUnique:jest.fn<any>().mockResolvedValue({cars:[]})},
   registration:{findMany:jest.fn<any>().mockResolvedValue([{...common,configurationSnapshot:snapshot},real])},
   record:{findMany:jest.fn<any>().mockResolvedValue([])}};
  prisma.$transaction=jest.fn<any>().mockImplementation(async fn=>fn({...prisma,$queryRaw:async()=>[]}));
  const history=await new HistoryService(prisma).getParticipantHistory('person','ADMIN');
  expect(history.registrations[0]).toMatchObject({configurationVersionId:null,results:common.results});
  expect(history.registrations[0].configurationSnapshot).toEqual({configurationPending:true,entryEquipmentNotProvided:true,postStageCompletion:later});
  expect(history.registrations[1]).toEqual(real);
  expect(snapshot.configurationId).toBe('internal');
 });
});
