import {jest} from '@jest/globals';
import {DisqualificationsService} from './disqualifications.service';
import {DisqualificationsController} from './disqualifications.controller';
const admin={id:'admin',role:'ADMIN',isActive:true,sportAuthorityMode:'LEGACY_RU',emailVerifiedAt:new Date()};
const stage={id:'stage',seasonId:'season',season:{id:'season',seriesCode:'RU'}};
const season={id:'season',seriesCode:'RU'};
const ban={participantId:'person',id:'ban',participantId:'person',status:'ACTIVE',scope:'STAGE',stageId:'stage',seasonId:null,reason:'fixture',stage,season:null};
const input={participantId:'person',issuedByUserId:'admin',scope:'STAGE' as const,stageId:'stage',reason:'fixture'};
const revoke={revokedByUserId:'admin',revokeReason:'fixture-removed'};
const find=(row:any)=>({findUnique:jest.fn<any>().mockResolvedValue(row)});
function fixture(){
 const tx:any={$queryRaw:jest.fn<any>().mockResolvedValue([{blocked:false}]),user:find(admin),participant:find({id:'person'}),stage:find(stage),season:find(season),disqualification:{findFirst:jest.fn<any>().mockResolvedValue(null),findUnique:jest.fn<any>().mockResolvedValue(ban),create:jest.fn<any>().mockResolvedValue(ban),update:jest.fn<any>().mockResolvedValue({...ban,status:'REVOKED',revokeReason:revoke.revokeReason})},auditLog:{create:jest.fn<any>()}};
 const db:any={user:find(admin),participant:find({id:'person'}),stage:find(stage),season:find(season),disqualification:{findUnique:jest.fn<any>().mockResolvedValue(ban),findMany:jest.fn<any>().mockResolvedValue([])},$transaction:jest.fn<any>().mockImplementation(async fn=>fn(tx))};
 const recalc:any={recalculateForDisqualification:jest.fn<any>()};return {db,tx,recalc,service:new DisqualificationsService(db,recalc)};
}
describe('sanctions authority and concurrency',()=>{
 it('re-reads fresh administrator mode and identity inside the same transaction before create',async()=>{
  const {service,tx,recalc}=fixture();
  tx.user.findUnique.mockResolvedValue({...admin,role:'PARTICIPANT',sportAuthorityMode:'SCOPED'});
  await expect(service.create(input)).rejects.toMatchObject({status:409});
  expect(tx.disqualification.create).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();expect(recalc.recalculateForDisqualification).not.toHaveBeenCalled();
 });
 it('rejects foreign/malformed target inside transaction although outer lookup was RU',async()=>{
  const {service,tx}=fixture();
  tx.stage.findUnique.mockResolvedValue({...stage,season:{id:'season',seriesCode:'KZ'}});
  await expect(service.create(input)).rejects.toMatchObject({status:404});
  tx.stage.findUnique.mockResolvedValue({...stage,seasonId:'wrong'});
  await expect(service.create(input)).rejects.toMatchObject({status:404});
  tx.season.findUnique.mockResolvedValue({...season,seriesCode:'INT'});
  await expect(service.create({...input,scope:'SEASON',stageId:undefined,seasonId:'season'})).rejects.toMatchObject({status:404});
  expect(tx.disqualification.create).not.toHaveBeenCalled();
 });
 it('fails malformed target combinations before any storage lookup',async()=>{
  const {service,db,tx}=fixture();
  for(const body of [{...input,scope:'UNKNOWN'},{...input,scope:'FORMAT',stageId:''},{...input,scope:'FORMAT',stageId:[]},{...input,scope:'SEASON',seasonId:'season'},{...input,scope:'STAGE',seasonId:''}]){
   await expect(service.create(body as any)).rejects.toMatchObject({status:400});
  }
  expect(db.$transaction).not.toHaveBeenCalled();expect(db.participant.findUnique).not.toHaveBeenCalled();expect(tx.disqualification.create).not.toHaveBeenCalled();
 });
 it('creates FORMAT globally without stage or season lookup and audits once',async()=>{
  const {service,db,tx,recalc}=fixture();tx.disqualification.create.mockResolvedValue({...ban,scope:'FORMAT',stageId:null,stage:null});
  await expect(service.create({...input,scope:'FORMAT',stageId:undefined})).resolves.toMatchObject({scope:'FORMAT',stageId:null});
  expect(db.user.findUnique).not.toHaveBeenCalled();expect(db.participant.findUnique).not.toHaveBeenCalled();
  expect(tx.user.findUnique).toHaveBeenCalled();expect(tx.participant.findUnique).toHaveBeenCalled();
  expect(tx.stage.findUnique).not.toHaveBeenCalled();expect(tx.season.findUnique).not.toHaveBeenCalled();
  expect(tx.disqualification.create.mock.calls[0][0].data).toMatchObject({scope:'FORMAT',stageId:null,seasonId:null});
  expect(tx.auditLog.create).toHaveBeenCalledTimes(1);expect(recalc.recalculateForDisqualification).toHaveBeenCalledWith('FORMAT',null,null);
 });
 it('holds global FORMAT create and revoke when any canonical national history remains unreconciled',async()=>{
  const {service,tx,recalc}=fixture();tx.$queryRaw.mockResolvedValue([{blocked:true}]);
  await expect(service.create({...input,scope:'FORMAT',stageId:undefined})).rejects.toMatchObject({status:409,response:{code:'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED'}});
  tx.disqualification.findUnique.mockResolvedValue({...ban,scope:'FORMAT',stageId:null,stage:null});
  await expect(service.revoke('ban',revoke)).rejects.toMatchObject({status:409,response:{code:'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED'}});
  expect(tx.disqualification.create).not.toHaveBeenCalled();expect(tx.disqualification.update).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();expect(recalc.recalculateForDisqualification).not.toHaveBeenCalled();
 });
 it('maps exact database retention conflict without masking other database errors',async()=>{
  const {service,db,recalc}=fixture();
  db.$transaction.mockRejectedValueOnce({code:'P2004',meta:{database_error:'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED'}});
  await expect(service.create(input)).rejects.toMatchObject({status:409,response:{code:'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED'}});expect(recalc.recalculateForDisqualification).not.toHaveBeenCalled();
 });
 it('rechecks administrator validity on revoke before any target change',async()=>{
  const {service,tx,recalc}=fixture();tx.user.findUnique.mockResolvedValue({...admin,sportAuthorityMode:'SCOPED'});
  await expect(service.revoke('ban',revoke)).rejects.toMatchObject({status:409});
  expect(tx.disqualification.update).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();expect(recalc.recalculateForDisqualification).not.toHaveBeenCalled();
 });
 it('rechecks revoked state inside transaction and rejects stale duplicate before update/audit',async()=>{
  const {service,tx,recalc}=fixture();tx.disqualification.findUnique.mockResolvedValue({...ban,status:'REVOKED'});
  await expect(service.revoke('ban',revoke)).rejects.toMatchObject({status:409});
  expect(tx.disqualification.update).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();expect(recalc.recalculateForDisqualification).not.toHaveBeenCalled();
 });
 it('conditions revocation on ACTIVE and maps concurrent no-row/serialization to 409 without extra audit',async()=>{
  const {service,tx,recalc}=fixture();
  for(const code of ['P2025','P2034']){tx.disqualification.update.mockRejectedValueOnce({code});await expect(service.revoke('ban',revoke)).rejects.toMatchObject({status:409});}
  expect(tx.disqualification.update.mock.calls[0][0].where).toMatchObject({id:'ban',status:'ACTIVE'});
  expect(tx.auditLog.create).not.toHaveBeenCalled();expect(recalc.recalculateForDisqualification).not.toHaveBeenCalled();
 });
 it('maps actual driver-adapter commit conflict to 409 on create and revoke without recalculation',async()=>{
  const {service,db,recalc}=fixture();
  const conflict=Object.assign(new Error('TransactionWriteConflict'),{name:'DriverAdapterError',cause:{kind:'TransactionWriteConflict'}});
  db.$transaction.mockRejectedValueOnce(conflict);
  await expect(service.create(input)).rejects.toMatchObject({status:409});
  db.$transaction.mockRejectedValueOnce(conflict);
  await expect(service.revoke('ban',revoke)).rejects.toMatchObject({status:409});
  expect(recalc.recalculateForDisqualification).not.toHaveBeenCalled();
  const unrelated=Object.assign(new Error('DatabaseAccessDenied'),{name:'DriverAdapterError',cause:{kind:'DatabaseAccessDenied'}});
  db.$transaction.mockRejectedValueOnce(unrelated);
  await expect(service.create(input)).rejects.toBe(unrelated);
 });
 it('revoke denies foreign scope despite previously visible stale row; successful legacy revoke audits once',async()=>{
  const {service,tx,db,recalc}=fixture();
  tx.disqualification.findUnique.mockResolvedValueOnce({...ban,stage:{...stage,season:{id:'season',seriesCode:'KZ'}}});
  await expect(service.revoke('ban',revoke)).rejects.toMatchObject({status:404});
  tx.disqualification.findUnique.mockResolvedValue({...ban,stage:{...stage,season:{id:'season',seriesCode:null}}});
  await expect(service.revoke('ban',revoke)).resolves.toMatchObject({status:'REVOKED'});
  expect(db.user.findUnique).not.toHaveBeenCalled();expect(db.disqualification.findUnique).not.toHaveBeenCalled();
  expect(tx.auditLog.create).toHaveBeenCalledTimes(1);expect(recalc.recalculateForDisqualification).toHaveBeenCalledTimes(1);
 });
 it('keeps sanction kind distinct from a query-only RU activation assertion',async()=>{
  const service:any={findAll:jest.fn<any>().mockResolvedValue([]),create:jest.fn<any>()};const controller=new DisqualificationsController(service);
  expect(()=>controller.findAll(undefined,'FORMAT',undefined,undefined,undefined,undefined,{sportSeries:'KZ'})).toThrow();
  expect(()=>controller.findAll(undefined,'STAGE',undefined,undefined,undefined,undefined,{'sportSeries[]':'RU'})).toThrow();
  expect(()=>controller.create({user:{sub:'admin'}} as any,{scope:'FORMAT'} as any,{sportSeries:'INT'})).toThrow();
  await controller.findAll(undefined,'FORMAT',undefined,undefined,undefined,undefined,{sportSeries:'RU'});
  expect(service.findAll).toHaveBeenCalledWith(expect.objectContaining({scope:'FORMAT'}));
  expect(service.create).not.toHaveBeenCalled();
 });
 it('never applies a stage/season filter to a legacy FORMAT ancillary field',async()=>{
  const {service,db}=fixture();await service.findAll({stageId:'foreign'});
  expect(db.disqualification.findMany.mock.calls[0][0].where.AND).toContainEqual({scope:'STAGE',stageId:'foreign'});
  await service.findAll({seasonId:'foreign-season'});
  expect(db.disqualification.findMany.mock.calls[1][0].where.AND).toContainEqual({scope:'SEASON',seasonId:'foreign-season'});
 });
 it('retains global legacy FORMAT read but strips irrelevant foreign target links from staff payload',async()=>{
  const {service,db}=fixture();db.disqualification.findUnique.mockResolvedValue({...ban,scope:'FORMAT',stageId:'foreign',seasonId:'foreign-season',stage:{id:'foreign'},season:{id:'foreign-season'}});
  expect(await service.findOne('ban')).toMatchObject({scope:'FORMAT',stageId:null,seasonId:null,stage:null,season:null});
 });
});
