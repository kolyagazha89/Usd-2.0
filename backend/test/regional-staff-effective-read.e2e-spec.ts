import {jest} from '@jest/globals';
import {randomUUID} from 'node:crypto';
import {PrismaService} from '../src/prisma/prisma.service';
import {inspectRegionalStaffReadCandidate as inspect,managedRegionalRoleKey,REGIONAL_READ_GATE} from '../src/common/regional-staff-effective-read';
jest.setTimeout(30000);
const suite=process.env.USD_REGIONAL_STAFF_READ_TEST==='1'?describe:describe.skip;
suite('regional read candidate actual synthetic PostgreSQL 18 grants',()=>{
 let db:PrismaService;
 const date=new Date('2090-05-01T10:00:00Z'),staff='read-candidate-user',stage='read-by-stage',other='read-other-stage',season='read-by-season';
 const countryRole='read-country-role',stageRole='read-stage-role',partnerRole='read-partner-role';
 const previous=process.env[REGIONAL_READ_GATE];
 const denied={status:'DENIED',readAuthorized:false,writeAuthorized:false,activationAuthorized:false};
 const hold={...denied,status:'HOLD_MATCHED_UNATTESTED_GRANT',blocker:'MANAGED_ACTIVATION_LEDGER_UNAVAILABLE'};
 const read=(id=stage,op='stages.view',entity='STAGE')=>inspect(db,staff,entity,id,op);
 const snapshot=async()=>({users:await db.user.findMany({select:{id:true,role:true,sportAuthorityMode:true,customRoleId:true,isActive:true,updatedAt:true},orderBy:{id:'asc'}}),roles:await db.role.findMany({orderBy:{id:'asc'}}),series:await db.userSeriesRoleGrant.findMany({orderBy:{roleId:'asc'}}),stages:await db.userStageRoleGrant.findMany({orderBy:{roleId:'asc'}}),drafts:await db.regionalStaffAssignmentDraft.findMany(),sessions:await db.refreshSession.count(),audit:await db.auditLog.count()});
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_regional_staff_read'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();
  const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;
  if(server.database!=='usd_regional_staff_read'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.season.count()||await db.userSeriesRoleGrant.count()||await db.userStageRoleGrant.count()||await db.regionalStaffAssignmentDraft.count()||await db.country.count({where:{code:'BY'}}))throw Error('Verified dedicated empty PostgreSQL 18 database required');
  process.env[REGIONAL_READ_GATE]='candidate-read-v1';
  await db.country.create({data:{code:'BY',name:'Synthetic Belarus',currencyCode:'BYN',isEnabled:true}});
  await db.competitionSeries.create({data:{code:'USD_BY',name:'Synthetic Belarus',kind:'NATIONAL',countryCode:'BY',isEnabled:true}});
  for(const [i,[scope,seriesCode,host]] of [['by','USD_BY','RU'],['ru',null,'BY'],['int','INT','BY']].entries()){
   await db.season.create({data:{id:`read-${scope}-season`,year:2090+i,name:'Synthetic season',status:'DRAFT',isActive:false,seriesCode}});
   await db.stage.create({data:{id:`read-${scope}-stage`,seasonId:`read-${scope}-season`,name:'Synthetic stage',stageNumber:1,date,status:'PUBLISHED',hostCountryCode:host}});
  }
  await db.stage.create({data:{id:other,seasonId:season,name:'Synthetic other',stageNumber:2,date,status:'PUBLISHED',hostCountryCode:'BY'}});
  await db.user.create({data:{id:staff,email:staff+'@example.invalid',passwordHash:'fixture',role:'PARTICIPANT',emailVerifiedAt:date,sportAuthorityMode:'SCOPED'}});
  await db.regionalStaffAssignmentDraft.create({data:{userId:staff,role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:stage,revision:randomUUID()}});
  for(const [id,key] of [[countryRole,managedRegionalRoleKey('JUDGE',null)],[stageRole,managedRegionalRoleKey('JUDGE',stage)],[partnerRole,managedRegionalRoleKey('PARTNER',null)]])await db.role.create({data:{id,key,name:'Synthetic reserved role',isSystem:true,permissions:{}}});
 });
 afterAll(async()=>{if(previous===undefined)delete process.env[REGIONAL_READ_GATE];else process.env[REGIONAL_READ_GATE]=previous;if(db)await db.$disconnect();});
 it('actual grant not draft, exact enabled national scope, never any authority or mutation',async()=>{
  const before=await snapshot();await expect(read()).resolves.toEqual(denied);await expect(snapshot()).resolves.toEqual(before);
  await db.userSeriesRoleGrant.create({data:{userId:staff,seriesCode:'USD_BY',roleId:countryRole}});
  try{const given=await snapshot();await expect(read()).resolves.toEqual(hold);await expect(read(other)).resolves.toEqual(hold);for(const id of ['read-ru-stage','read-int-stage'])await expect(read(id)).resolves.toEqual(denied);await expect(read(stage,'results.create')).resolves.toEqual(denied);await expect(snapshot()).resolves.toEqual(given);
   await db.country.update({where:{code:'BY'},data:{isEnabled:false}});await expect(read()).resolves.toEqual(denied);await db.country.update({where:{code:'BY'},data:{isEnabled:true}});
  }finally{await db.userSeriesRoleGrant.deleteMany({where:{userId:staff}});}
 });
 it('stage-only exact stage, unrelated grants deny entirely; immutable policy ledger still absent',async()=>{
  await db.userStageRoleGrant.create({data:{userId:staff,roleId:stageRole,stageId:stage}});
  try{await expect(read()).resolves.toEqual(hold);await expect(read(other)).resolves.toEqual(denied);await expect(read(season,'stages.list','SEASON')).resolves.toEqual(denied);
   await db.userSeriesRoleGrant.create({data:{userId:staff,seriesCode:'USD_BY',roleId:partnerRole}});await expect(read()).resolves.toEqual(denied);await db.userSeriesRoleGrant.deleteMany({where:{userId:staff}});
   await db.role.update({where:{id:stageRole},data:{permissions:{stages:{view:true}}}});await expect(read()).resolves.toEqual(denied);await db.role.update({where:{id:stageRole},data:{permissions:{}}});
   await db.user.update({where:{id:staff},data:{isActive:false}});await expect(read()).resolves.toEqual(denied);await db.user.update({where:{id:staff},data:{isActive:true}});
  }finally{await db.userStageRoleGrant.deleteMany({where:{userId:staff}});await db.userSeriesRoleGrant.deleteMany({where:{userId:staff}});}
 });
});
