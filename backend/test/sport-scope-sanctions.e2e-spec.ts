import {jest} from '@jest/globals';
import {PrismaService} from '../src/prisma/prisma.service';
import {DisqualificationsService} from '../src/disqualifications/disqualifications.service';

jest.setTimeout(30000);
const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('canonical sanction authority and race safety, PostgreSQL 18',()=>{
 const p='sanctions-scope-fixture',actorId=p+'-admin',scopedId=p+'-scoped',participantId=p+'-participant';
 const seasonIds=[p+'-ru',p+'-kz',p+'-legacy'];
 const stageIds=seasonIds.map(id=>id+'-stage');
 const date=new Date('2097-01-01T10:00:00Z');
 let db:PrismaService,safe=false;
 const recalc={recalculateForDisqualification:jest.fn<any>().mockResolvedValue({})};
 let service:DisqualificationsService;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_scope_test'||url.search||url.hash)throw Error('Use an empty disposable loopback database');
  db=new PrismaService(); await db.$connect();
  const [version]=await db.$queryRaw<Array<{version:string}>>`SELECT current_setting('server_version_num') AS version`;
  if(!version.version.startsWith('18')||await db.season.count()||await db.stage.count()||await db.participant.count()||await db.disqualification.count())throw Error('Empty PostgreSQL 18 sanctions fixture required');
  safe=true;service=new DisqualificationsService(db,recalc as any);
  await db.user.createMany({data:[{id:actorId,email:`${actorId}@example.invalid`,passwordHash:'synthetic',role:'ADMIN',emailVerifiedAt:date},{id:scopedId,email:`${scopedId}@example.invalid`,passwordHash:'synthetic',sportAuthorityMode:'SCOPED',emailVerifiedAt:date}]});
  await db.participant.create({data:{id:participantId,firstName:'Synthetic',lastName:'Sanctions'}});
  await db.season.createMany({data:seasonIds.map((id,i)=>({id,name:'Synthetic season '+i,year:2094+i,seriesCode:['RU','KZ',null][i]}))});
  await db.stage.createMany({data:stageIds.map((id,i)=>({id,seasonId:seasonIds[i],stageNumber:1,name:id,date,status:'PUBLISHED',hostCountryCode:i===0?'KZ':'RU'}))});
 });
 afterAll(async()=>{
  if(!db)return;
  try{if(safe){
   await db.auditLog.deleteMany({where:{userId:{in:[actorId,scopedId]}}});
   await db.disqualification.deleteMany({where:{participantId}});
   await db.stage.deleteMany({where:{id:{in:stageIds}}});
   await db.season.deleteMany({where:{id:{in:seasonIds}}});
   await db.participant.deleteMany({where:{id:participantId}});
   await db.user.deleteMany({where:{id:{in:[actorId,scopedId]}}});
  }}finally{await db.$disconnect();}
 });
 const input=()=>({participantId,issuedByUserId:actorId,reason:'Synthetic reason'});
 const revoke=()=>({revokedByUserId:actorId,revokeReason:'Synthetic revocation'});
 it('blocks foreign and scoped actor writes, keeps FORMAT global and owner sees foreign sanctions',async()=>{
  await expect(service.create({...input(),scope:'STAGE',stageId:stageIds[1]})).rejects.toMatchObject({status:404});
  await expect(service.create({...input(),scope:'SEASON',seasonId:seasonIds[1]})).rejects.toMatchObject({status:404});
  await expect(service.create({...input(),issuedByUserId:scopedId,scope:'FORMAT'})).rejects.toMatchObject({status:409});
  await expect(service.create({...input(),scope:'FORMAT',stageId:''})).rejects.toMatchObject({status:400});
  // Model an already-existing foreign sanction: keep stored data/owner view;
  // current RU staff cannot see or revoke it.
  const foreign=await db.disqualification.create({data:{...input(),scope:'STAGE',stageId:stageIds[1]}});
  await expect(service.findOne(foreign.id)).rejects.toMatchObject({status:404});
  await expect(service.revoke(foreign.id,revoke())).rejects.toMatchObject({status:404});
  const global=await service.create({...input(),scope:'FORMAT'});
  expect(global).toMatchObject({scope:'FORMAT',stageId:null,seasonId:null});
  expect((await service.getActiveForParticipantAtStage(participantId,stageIds[0])).map(row=>row.id)).toEqual([global.id]);
  expect((await service.findAll()).map(row=>row.id)).toEqual([global.id]);
  expect((await service.listActiveForOwnProfile(participantId)).map(row=>row.id).sort()).toEqual([foreign.id,global.id].sort());
  expect(await db.disqualification.findUniqueOrThrow({where:{id:foreign.id}})).toMatchObject({status:'ACTIVE',stageId:stageIds[1]});
  expect(await db.auditLog.count({where:{entity:'Disqualification',entityId:global.id,action:'DISQUALIFICATION_CREATED'}})).toBe(1);
 });
 it('only one concurrent create and revoke succeeds; audit and recalculation follow each committed transition',async()=>{
  recalc.recalculateForDisqualification.mockClear();
  const request={...input(),scope:'STAGE' as const,stageId:stageIds[0]};
  const attempts=await Promise.allSettled([service.create(request),service.create(request)]);
  const successes=attempts.filter((entry):entry is PromiseFulfilledResult<Awaited<ReturnType<typeof service.create>> >=>entry.status==='fulfilled');
  expect(successes).toHaveLength(1);
  const loser=attempts.find(entry=>entry.status==='rejected');expect(loser).toMatchObject({status:'rejected',reason:{status:409}});
  const id=successes[0].value.id;
  expect(await db.disqualification.count({where:{participantId,scope:'STAGE',stageId:stageIds[0],status:'ACTIVE'}})).toBe(1);
  const revoked=await Promise.allSettled([service.revoke(id,revoke()),service.revoke(id,revoke())]);
  expect(revoked.filter(entry=>entry.status==='fulfilled')).toHaveLength(1);
  expect(revoked.find(entry=>entry.status==='rejected')).toMatchObject({status:'rejected',reason:{status:409}});
  expect(await db.disqualification.findUniqueOrThrow({where:{id}})).toMatchObject({status:'REVOKED',revokedByUserId:actorId});
  expect(await db.auditLog.count({where:{entity:'Disqualification',entityId:id,action:'DISQUALIFICATION_CREATED'}})).toBe(1);
  expect(await db.auditLog.count({where:{entity:'Disqualification',entityId:id,action:'DISQUALIFICATION_REVOKED'}})).toBe(1);
  expect(recalc.recalculateForDisqualification).toHaveBeenCalledTimes(2);
 });
 it('legacy null is RU and an inactive fresh administrator cannot revoke',async()=>{
  const row=await service.create({...input(),scope:'SEASON',seasonId:seasonIds[2]});
  await db.user.update({where:{id:actorId},data:{isActive:false}});
  try{await expect(service.revoke(row.id,revoke())).rejects.toMatchObject({status:409});}
  finally{await db.user.update({where:{id:actorId},data:{isActive:true}});}
  expect(await db.disqualification.findUniqueOrThrow({where:{id:row.id}})).toMatchObject({status:'ACTIVE'});
  await expect(service.revoke(row.id,revoke())).resolves.toMatchObject({status:'REVOKED'});
 });
});
