import {jest} from '@jest/globals';
import {randomUUID} from 'node:crypto';
import {PrismaService} from '../src/prisma/prisma.service';
import {resolveRegionalCanonicalTarget,planRegionalStaffTarget} from '../src/common/regional-canonical-target';

jest.setTimeout(30000);
const suite=process.env.USD_REGIONAL_CANONICAL_TARGET_TEST==='1'?describe:describe.skip;
suite('regional canonical target actual PostgreSQL 18 provenance, draft-only',()=>{
 let db:PrismaService;
 const date=new Date('2090-05-01T10:00:00Z'),participant='target-fixture-participant',direction='target-fixture-direction',klass='target-fixture-class';
 const judge='target-fixture-judge',partner='target-fixture-partner';
 const season=(s:string)=>'target-season-'+s,stage=(s:string)=>'target-stage-'+s,reg=(s:string)=>'target-reg-'+s;
 const activeInput=[['ru',null],['by','USD_BY'],['int','INT'],['kg','KG_OPEN']] as const;
 const confirmed=()=>({status:'MATCHED_DRAFT_TEMPLATE',activationAuthorized:false});
 const denied=()=>({status:'DENIED',activationAuthorized:false});
 const prove=(entity:string,id:string)=>resolveRegionalCanonicalTarget(db,entity,id);
 const plan=(user:string,entity:string,id:string,op:string)=>planRegionalStaffTarget(db,user,entity,id,op);
 const snapshot=async()=>({
   assignments:await db.regionalStaffAssignmentDraft.findMany({orderBy:{userId:'asc'}}),
   activeUsers:await db.user.findMany({where:{id:{in:[judge,partner]}},orderBy:{id:'asc'},select:{id:true,role:true,sportAuthorityMode:true,customRoleId:true,isActive:true,updatedAt:true}}),
   seriesGrants:await db.userSeriesRoleGrant.count(),stageGrants:await db.userStageRoleGrant.count(),sessions:await db.refreshSession.count(),audit:await db.auditLog.count()
 });
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_regional_target_scope'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();
  const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;
  if(server.database!=='usd_regional_target_scope'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.season.count()||await db.registration.count()||await db.regionalStaffAssignmentDraft.count()||await db.country.count({where:{code:{in:['BY','KG']}}}))throw Error('Verified dedicated empty PostgreSQL 18 database required');
  for(const [code,name,currencyCode,seriesCode] of [['BY','Synthetic Belarus','BYN','USD_BY'],['KG','Synthetic Kyrgyzstan','KGS','KG_OPEN']]){
   await db.country.create({data:{code,name,currencyCode,isEnabled:false}});
   await db.competitionSeries.create({data:{code:seriesCode,name,kind:'NATIONAL',countryCode:code,isEnabled:false}});
  }
  await db.participant.create({data:{id:participant,firstName:'Synthetic',lastName:'Fixture'}});
  await db.direction.create({data:{id:direction,name:'Synthetic direction'}});
  await db.class.create({data:{id:klass,code:'target-fixture-class',name:'Synthetic class',directionId:direction}});
  for(const [i,[scope,seriesCode]] of activeInput.entries()){
   await db.season.create({data:{id:season(scope),year:2090+i,name:'Synthetic season',status:'DRAFT',isActive:false,seriesCode}});
   await db.stage.create({data:{id:stage(scope),seasonId:season(scope),name:'Synthetic stage',stageNumber:1,date,status:'DRAFT',hostCountryCode:scope==='int'?'BY':scope==='by'?'RU':'KZ'}});
   const id=reg(scope);
   await db.car.create({data:{id,participantId:participant,brand:'Synthetic',model:'Fixture',registrationNumber:'RGT-'+i}});
   await db.carConfiguration.create({data:{id,carId:id,name:'Synthetic config'}});
   await db.carConfigurationVersion.create({data:{id,configurationId:id,version:1}});
   await db.registration.create({data:{id,participantId:participant,carId:id,stageId:stage(scope),participantNumber:1,configurationVersionId:id,configurationSnapshot:{},source:'PRE_REGISTRATION'}});
   await db.registrationNumber.create({data:{id,registrationId:id,stageId:stage(scope),number:1,isPrimary:true}});
   await db.registrationClass.create({data:{id,registrationId:id,classId:klass,numberId:id}});
   await db.result.create({data:{id,registrationId:id,registrationClassId:id,value:156,unit:'DB',place:1}});
  }
  for(const [scope,number,status,isDeleted] of [['by-other',2,'DRAFT',false],['by-cancelled',3,'CANCELLED',false],['by-deleted',4,'DRAFT',true]] as const)
   await db.stage.create({data:{id:stage(scope),seasonId:season('by'),name:'Synthetic extra stage',stageNumber:number,date,status,isDeleted}});
  for(const [id,role,stageId] of [[judge,'JUDGE',stage('by')],[partner,'PARTNER',null]] as const){
   await db.user.create({data:{id,email:id+'@example.invalid',passwordHash:'fixture',role:'PARTICIPANT',emailVerifiedAt:date}});
   await db.regionalStaffAssignmentDraft.create({data:{userId:id,role,countryCode:'BY',seriesCode:'USD_BY',stageId,revision:randomUUID()}});
  }
 });
 afterAll(async()=>{if(db)await db.$disconnect();});
 it('resolves all five exact lineages and dynamic BY/KG, true INT and legacy RU from registry only',async()=>{
  for(const [scope,seriesCode,countryCode,kind] of [['ru','RU','RU','NATIONAL'],['by','USD_BY','BY','NATIONAL'],['kg','KG_OPEN','KG','NATIONAL'],['int','INT',null,'INTERNATIONAL']] as const){
   await expect(prove('SEASON',season(scope))).resolves.toMatchObject({kind,seriesCode,countryCode,stageId:null});
   for(const [entity,id] of [['STAGE',stage(scope)],['REGISTRATION',reg(scope)],['REGISTRATION_CLASS',reg(scope)],['RESULT',reg(scope)]])
    await expect(prove(entity,id)).resolves.toMatchObject({kind,seriesCode,countryCode,stageId:stage(scope),seasonId:season(scope)});
  }
 });
 it('matches stored plan for exact target only; rejects own-country-hosted INT, cross-country and stage-wide expansion without mutations',async()=>{
  const before=await snapshot();
  await expect(plan(judge,'STAGE',stage('by'),'stages.view')).resolves.toEqual(confirmed());
  await expect(plan(judge,'REGISTRATION_CLASS',reg('by'),'results.create')).resolves.toEqual(confirmed());
  await expect(plan(partner,'SEASON',season('by'),'stages.draft.create')).resolves.toEqual(confirmed());
  await expect(plan(partner,'STAGE',stage('by'),'stages.draft.update')).resolves.toEqual(confirmed());
  for(const [id,entity,op] of [[stage('int'),'STAGE','stages.view'],[stage('ru'),'STAGE','stages.view'],[stage('kg'),'STAGE','stages.view'],[stage('by-other'),'STAGE','stages.view'],[season('by'),'SEASON','stages.list'],[reg('by'),'RESULT','results.create']])
   await expect(plan(judge,entity,id,op)).resolves.toEqual(denied());
  await expect(snapshot()).resolves.toEqual(before);
 });
 it('rejects FK-valid wrong registration number owner, wrong number stage and result registration/class disagreement',async()=>{
  const id=reg('by'),other=reg('kg');
  await db.registrationClass.update({where:{id},data:{numberId:other}});
  try{await expect(prove('REGISTRATION_CLASS',id)).rejects.toMatchObject({status:404});await expect(prove('RESULT',id)).rejects.toMatchObject({status:404});await expect(plan(judge,'REGISTRATION_CLASS',id,'results.create')).resolves.toEqual(denied());}
  finally{await db.registrationClass.update({where:{id},data:{numberId:id}});}
  await db.registrationNumber.update({where:{id},data:{stageId:stage('by-other')}});
  try{await expect(prove('REGISTRATION_CLASS',id)).rejects.toMatchObject({status:404});await expect(prove('RESULT',id)).rejects.toMatchObject({status:404});}
  finally{await db.registrationNumber.update({where:{id},data:{stageId:stage('by')}});}
  await db.result.update({where:{id},data:{registrationId:other}});
  try{await expect(prove('RESULT',id)).rejects.toMatchObject({status:404});}
  finally{await db.result.update({where:{id},data:{registrationId:id}});}
  await expect(prove('RESULT',id)).resolves.toMatchObject({stageId:stage('by')});
 });
 it('refuses deleted/cancelled or stale subject plans and partner open/published stage draft editing',async()=>{
  for(const s of ['by-cancelled','by-deleted']){
   await expect(prove('STAGE',stage(s))).rejects.toMatchObject({status:404});
   await expect(plan(partner,'STAGE',stage(s),'stages.view')).resolves.toEqual(denied());
  }
  await db.user.update({where:{id:judge},data:{isActive:false}});
  try{await expect(plan(judge,'STAGE',stage('by'),'stages.view')).resolves.toEqual(denied());}
  finally{await db.user.update({where:{id:judge},data:{isActive:true}});}
  await db.stage.update({where:{id:stage('by')},data:{status:'PUBLISHED'}});
  try{await expect(plan(partner,'STAGE',stage('by'),'stages.draft.update')).resolves.toEqual(denied());}
  finally{await db.stage.update({where:{id:stage('by')},data:{status:'DRAFT'}});}
 });
});
