import {jest} from '@jest/globals';
import {NameNormalizerService} from '../common/names/name-normalizer.service';
import {HistoricalEmailReconciliationService} from './historical-email-reconciliation.service';
function fixture(){
 const db:any={
  participant:{findMany:jest.fn(async()=>[{id:'one',firstName:'Иван',lastName:'Иванов',middleName:null,registrations:[{stageId:'stage-a',participantNumber:1},{stageId:'stage-b',participantNumber:22}]}])},
  participantLegacyEmail:{findMany:jest.fn(async()=>[])},participantMergeRedirect:{findMany:jest.fn(async()=>[])},
  stage:{findMany:jest.fn(async()=>[{id:'stage-b',stageNumber:2,city:'Тюмень',name:'Synthetic stage',date:new Date('2026-06-01T12:00:00Z'),legacyId:null,isDeleted:false,season:{year:2026,seriesCode:null}}])},
  importRow:{findMany:jest.fn(async()=>[{id:'row-1',rawData:{'Фамилия и имя':'Иванов Иван',Email:' ivan@example.ru ','Номер участника':22},importJob:{stageId:'stage-b'}}])},
  historicalImportBatch:{findMany:jest.fn(async()=>[])},
 };
 const tx:any={$executeRaw:jest.fn(async()=>[]),participantMergeRedirect:{findMany:jest.fn(async()=>[])},
  participantLegacyEmail:{findFirst:jest.fn(async()=>null),findUnique:jest.fn(async()=>null),createMany:jest.fn(async()=>({count:1}))},
  auditLog:{create:jest.fn(async()=>({id:'log'}))}};
 db.$transaction=jest.fn(async(fn:(tx:any)=>Promise<unknown>)=>fn(tx));
 return {db,tx};
}
describe('live database email source backfill',()=>{
 it('scans participant stage registrations against import rawData without relying on a source XLSX file',async()=>{
  const {db}=fixture();const result=await new HistoricalEmailReconciliationService(db,new NameNormalizerService()).preview();
  expect(result).toMatchObject({rowsWithEmail:1,matchedRows:1,safeProfiles:1,applied:false});
 });
 it('writes an email only after ADMIN confirmation, with one audit event',async()=>{
  const {db,tx}=fixture();const result=await new HistoricalEmailReconciliationService(db,new NameNormalizerService()).apply('admin');
  expect(result).toMatchObject({updatedProfiles:1,applied:true});
  expect(tx.participantLegacyEmail.createMany).toHaveBeenCalledWith({data:[{participantId:'one',email:'ivan@example.ru'}],skipDuplicates:true});
  expect(tx.auditLog.create).toHaveBeenCalledWith({data:expect.objectContaining({userId:'admin',action:'HISTORICAL_EMAIL_RECONCILIATION'})});
 });
});

const ruScope={OR:[{seriesCode:'RU'},{seriesCode:null}]};
const stage=(id:string,seriesCode:string|null,stageNumber=2)=>({id,stageNumber,city:'Тюмень',name:'Synthetic stage',date:new Date('2026-06-01T12:00:00Z'),legacyId:null,isDeleted:false,season:{year:2026,seriesCode}});
const person=(id:string,stageId:string)=>({id,firstName:'Тест',lastName:'Тестов',middleName:null,registrations:[{stageId,participantNumber:22}]});
const row=(stageId:string,email:string)=>({id:'raw-'+stageId,rawData:{'Фамилия и имя':'Тестов Тест',Email:email,'Номер участника':22},importJob:{stageId}});
const archivedRow=(email:string)=>({'Фамилия и имя':'Тестов Тест',Email:email,'Номер участника':22});
const batch=(version:number,registrations:unknown[],extra:Record<string,unknown>={})=>({id:'batch-'+version,plan:{version,...extra,stages:[{year:2026,number:2,city:'Тюмень',name:'Synthetic stage',date:'2026-06-01',registrations}]}});
test('foreign stages with same year/number cannot contribute raw rows or replace the legacy RU batch mapping',async()=>{
 const {db,tx}=fixture();
 db.participant.findMany.mockResolvedValue([person('ru','ru-stage'),person('kz','kz-stage'),person('int','int-stage')]);
 // Also exercise the actual-known-ID boundary independently of the mocked SQL predicate.
 db.stage.findMany.mockResolvedValue([stage('ru-stage',null),stage('kz-stage','KZ'),stage('int-stage','INT')]);
 db.importRow.findMany.mockResolvedValue([
  row('ru-stage','safe@example.invalid'),row('kz-stage','foreign@example.invalid'),
  row('int-stage','international@example.invalid'),row('unknown','unknown@example.invalid'),
 ]);
 db.historicalImportBatch.findMany.mockResolvedValue([batch(1,[archivedRow('safe@example.invalid')])]);
 const result=await new HistoricalEmailReconciliationService(db,new NameNormalizerService()).apply('admin');
 expect(result).toMatchObject({sourceRows:1,matchedRows:1,safeProfiles:1,updatedProfiles:1});
 expect(tx.participantLegacyEmail.createMany).toHaveBeenCalledWith({data:[{participantId:'ru',email:'safe@example.invalid'}],skipDuplicates:true});
 expect(db.stage.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{season:ruScope}}));
 expect(db.participant.findMany).toHaveBeenCalledWith(expect.objectContaining({select:expect.objectContaining({registrations:expect.objectContaining({where:{stage:{season:ruScope}}})})}));
 expect(db.importRow.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{type:'REGISTRATION',importJob:{stage:{season:ruScope}}}}));
 expect(db.historicalImportBatch.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{plan:{path:['version'],equals:1}}}));
});

test('unsupported or explicitly foreign archive versions cannot provide contact evidence',async()=>{
 const {db,tx}=fixture();
 db.participant.findMany.mockResolvedValue([person('ru','ru-stage')]);
 db.stage.findMany.mockResolvedValue([stage('ru-stage','RU')]);db.importRow.findMany.mockResolvedValue([]);
 db.historicalImportBatch.findMany.mockResolvedValue([
  batch(2,[archivedRow('unsupported@example.invalid')]),
  batch(1,[archivedRow('foreign@example.invalid')],{seriesCode:'KZ'}),
 ]);
 const result=await new HistoricalEmailReconciliationService(db,new NameNormalizerService()).apply('admin');
 expect(result).toMatchObject({sourceRows:0,safeProfiles:0,updatedProfiles:0});
 expect(db.$transaction).not.toHaveBeenCalled();
 expect(tx.participantLegacyEmail.createMany).not.toHaveBeenCalled();
});

test('ambiguous strict RU event identity aborts without choosing either stage or writing an email',async()=>{
 const {db,tx}=fixture();
 db.participant.findMany.mockResolvedValue([person('first','ru-first'),person('last','ru-last')]);
 db.stage.findMany.mockResolvedValue([stage('ru-first','RU'),stage('ru-last',null)]);
 db.importRow.findMany.mockResolvedValue([]);
 db.historicalImportBatch.findMany.mockResolvedValue([batch(1,[archivedRow('ambiguous@example.invalid')])]);
 await expect(new HistoricalEmailReconciliationService(db,new NameNormalizerService()).apply('admin')).rejects.toMatchObject({status:409});
 expect(db.$transaction).not.toHaveBeenCalled();expect(tx.participantLegacyEmail.createMany).not.toHaveBeenCalled();
});

test('global canonical merge and existing foreign-profile email collision remain protected',async()=>{
 const {db,tx}=fixture();
 db.participant.findMany.mockResolvedValue([person('ru','ru-stage'),person('foreign','foreign-stage'),person('retired','foreign-stage')]);
 db.stage.findMany.mockResolvedValue([stage('ru-stage','RU'),stage('foreign-stage','KZ')]);
 db.importRow.findMany.mockResolvedValue([row('ru-stage','owned@example.invalid')]);
 db.participantLegacyEmail.findMany.mockResolvedValue([{participantId:'foreign',email:'owned@example.invalid'},{participantId:'retired',email:'merged@example.invalid'}]);
 db.participantMergeRedirect.findMany.mockResolvedValue([{sourceId:'retired',targetId:'ru'}]);
 const result=await new HistoricalEmailReconciliationService(db,new NameNormalizerService()).apply('admin');
 expect(result).toMatchObject({safeProfiles:0,conflictingProfiles:1,updatedProfiles:0});
 expect(tx.participantLegacyEmail.createMany).not.toHaveBeenCalled();
 const second=fixture();
 second.db.participant.findMany.mockResolvedValue([person('canonical','foreign-stage'),person('retired','foreign-stage')]);
 second.db.stage.findMany.mockResolvedValue([stage('foreign-stage','KZ')]);
 second.db.importRow.findMany.mockResolvedValue([]);
 second.db.participantLegacyEmail.findMany.mockResolvedValue([{participantId:'retired',email:'merged@example.invalid'}]);
 second.db.participantMergeRedirect.findMany.mockResolvedValue([{sourceId:'retired',targetId:'canonical'}]);
 await expect(new HistoricalEmailReconciliationService(second.db,new NameNormalizerService()).apply('admin')).resolves.toMatchObject({updatedProfiles:1});
 expect(second.tx.participantLegacyEmail.createMany).toHaveBeenCalledWith({data:[{participantId:'canonical',email:'merged@example.invalid'}],skipDuplicates:true});
});

test('foreign profile remains in the global conflict domain even with no Russian appearance',async()=>{
 const {db,tx}=fixture();
 db.participant.findMany.mockResolvedValue([person('ru','ru-stage'),person('foreign','foreign-stage')]);
 db.stage.findMany.mockResolvedValue([stage('ru-stage','RU'),stage('foreign-stage','KZ')]);
 db.importRow.findMany.mockResolvedValue([row('ru-stage','owned@example.invalid')]);
 db.participantLegacyEmail.findMany.mockResolvedValue([{participantId:'foreign',email:'owned@example.invalid'}]);
 const result=await new HistoricalEmailReconciliationService(db,new NameNormalizerService()).apply('admin');
 expect(result).toMatchObject({sourceRows:1,matchedRows:1,safeProfiles:0,conflictingProfiles:1,updatedProfiles:0});
 expect(db.participantLegacyEmail.findMany).toHaveBeenCalledWith({select:{participantId:true,email:true}});
 expect(tx.participantLegacyEmail.createMany).not.toHaveBeenCalled();
});

test('renumbered RU archive event is identified by date/city rather than another stage at the old number',async()=>{
 const {db,tx}=fixture();
 db.participant.findMany.mockResolvedValue([person('correct','actual'),person('wrong','distractor')]);
 db.stage.findMany.mockResolvedValue([stage('actual','RU',9),{...stage('distractor','RU',2),date:new Date('2026-07-01T12:00:00Z')}]);
 db.importRow.findMany.mockResolvedValue([]);
 db.historicalImportBatch.findMany.mockResolvedValue([batch(1,[archivedRow('safe@example.invalid')])]);
 await expect(new HistoricalEmailReconciliationService(db,new NameNormalizerService()).apply('admin')).resolves.toMatchObject({matchedRows:1,safeProfiles:1,updatedProfiles:1});
 expect(tx.participantLegacyEmail.createMany).toHaveBeenCalledWith({data:[{participantId:'correct',email:'safe@example.invalid'}],skipDuplicates:true});
});
test('incomplete archived event identity never falls back to technical stage number',async()=>{
 const {db,tx}=fixture();
 db.participant.findMany.mockResolvedValue([person('wrong','ru-stage')]);
 db.stage.findMany.mockResolvedValue([stage('ru-stage','RU')]);db.importRow.findMany.mockResolvedValue([]);
 db.historicalImportBatch.findMany.mockResolvedValue([{id:'bad',plan:{version:1,stages:[{year:2026,number:2,registrations:[archivedRow('wrong@example.invalid')]}]}}]);
 await expect(new HistoricalEmailReconciliationService(db,new NameNormalizerService()).apply('admin')).resolves.toMatchObject({sourceRows:0,updatedProfiles:0});
 expect(tx.participantLegacyEmail.createMany).not.toHaveBeenCalled();
});
