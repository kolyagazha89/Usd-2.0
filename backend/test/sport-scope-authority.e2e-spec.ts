import {jest} from '@jest/globals';
import {PrismaService} from '../src/prisma/prisma.service';
import {canUseSportAuthority} from '../src/common/sport-authority';

jest.setTimeout(30000);
const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('inert sport authority expansion on disposable PostgreSQL 18',()=>{
 const marker='scope-authority-fixture';
 const ids={user:marker+'-user',admin:marker+'-admin',role:marker+'-role',grantee:marker+'-grantee',season:marker+'-season',stage:marker+'-stage',foreignStage:marker+'-stage-b',foreignSeries:'AUTHORITY_FIXTURE'};
 const date=new Date('2097-01-01T10:00:00Z');
 let db:PrismaService,safe=false;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_scope_test'||url.search||url.hash)throw Error('Use an empty disposable loopback database');
  db=new PrismaService(); await db.$connect();
  const [version]=await db.$queryRaw<Array<{version:string}>>`SELECT current_setting('server_version_num') AS version`;
  if(!version.version.startsWith('18')||await db.season.count()||await db.stage.count()||await db.participant.count()||await db.userSeriesRoleGrant.count()||await db.userStageRoleGrant.count())throw Error('Empty PostgreSQL 18 authority fixture required');
  safe=true;
 });
 afterAll(async()=>{
  if(!db)return;
  try {if(safe){
   await db.stage.deleteMany({where:{id:{in:[ids.stage,ids.foreignStage]}}});
   await db.season.deleteMany({where:{id:ids.season}});
   await db.user.deleteMany({where:{id:{in:[ids.user,ids.admin,ids.admin+'-invalid',ids.grantee]}}});
   await db.role.deleteMany({where:{id:ids.role}});
   await db.competitionSeries.deleteMany({where:{code:ids.foreignSeries}});
  }} finally {await db.$disconnect();}
 });
 it('adds metadata-only LEGACY_RU default and does not populate any grants; rejects misconfigured ADMIN',async()=>{
  const [column]=await db.$queryRaw<Array<{atthasmissing:boolean;missing:string}>>`SELECT atthasmissing,attmissingval::text AS missing FROM pg_attribute WHERE attrelid='"User"'::regclass AND attname='sportAuthorityMode'`;
  expect(column).toMatchObject({atthasmissing:true,missing:'{LEGACY_RU}'});
  expect(await db.user.count({where:{sportAuthorityMode:'SCOPED'}})).toBe(0);
  const user=await db.user.create({data:{id:ids.user,email:`${ids.user}@example.invalid`,passwordHash:'synthetic',emailVerifiedAt:date}});
  const admin=await db.user.create({data:{id:ids.admin,email:`${ids.admin}@example.invalid`,passwordHash:'synthetic',role:'ADMIN',emailVerifiedAt:date}});
  expect(user.sportAuthorityMode).toBe('LEGACY_RU');expect(admin.sportAuthorityMode).toBe('LEGACY_RU');
  expect(await db.userSeriesRoleGrant.count()).toBe(0);expect(await db.userStageRoleGrant.count()).toBe(0);
  await expect(db.user.update({where:{id:ids.admin},data:{sportAuthorityMode:'SCOPED'}})).rejects.toThrow();
  await expect(db.user.create({data:{id:ids.admin+'-invalid',email:`${ids.admin}-invalid@example.invalid`,passwordHash:'synthetic',role:'ADMIN',sportAuthorityMode:'SCOPED'}})).rejects.toThrow();
  await db.user.update({where:{id:ids.user},data:{sportAuthorityMode:'SCOPED'}});
  await expect(db.user.update({where:{id:ids.user},data:{role:'ADMIN'}})).rejects.toThrow();
  expect(await db.user.findUniqueOrThrow({where:{id:ids.admin}})).toMatchObject({role:'ADMIN',sportAuthorityMode:'LEGACY_RU'});
 });
 it('enforces authority tuples, actual target relation and revocation by deleting targets/role/user',async()=>{
  await db.role.create({data:{id:ids.role,key:ids.role,name:'Synthetic scoped judge',permissions:{registrations:['create']}}});
  await db.season.create({data:{id:ids.season,name:'Synthetic authority season',year:2097,seriesCode:'RU'}});
  await db.stage.createMany({data:[{id:ids.stage,seasonId:ids.season,stageNumber:1,name:'Synthetic stage A',date},{id:ids.foreignStage,seasonId:ids.season,stageNumber:2,name:'Synthetic stage B',date}]});
  await db.competitionSeries.create({data:{code:ids.foreignSeries,name:'Synthetic disposable series',kind:'INTERNATIONAL'}});
  const userId=ids.grantee,roleId=ids.role,stageId=ids.stage;
  await db.user.create({data:{id:userId,email:`${userId}@example.invalid`,passwordHash:'synthetic',sportAuthorityMode:'SCOPED',emailVerifiedAt:date}});
  await db.userStageRoleGrant.create({data:{userId,roleId,stageId}});
  await db.userSeriesRoleGrant.create({data:{userId,roleId,seriesCode:'KZ'}});
  const load=()=>db.user.findUniqueOrThrow({where:{id:userId},select:{id:true,role:true,sportAuthorityMode:true,isActive:true,emailVerifiedAt:true,customRoleId:true,customRole:{select:{id:true,permissions:true}},seriesRoleGrants:{include:{role:{select:{id:true,permissions:true}}}},stageRoleGrants:{include:{role:{select:{id:true,permissions:true}},stage:{select:{id:true,season:{select:{seriesCode:true}}}}}}}});
  const actor=await load();
  expect(canUseSportAuthority(actor,{seriesCode:'RU',stageId},'registrations.create')).toBe(true);
  expect(canUseSportAuthority(actor,{seriesCode:'RU',stageId:ids.foreignStage},'registrations.create')).toBe(false);
  expect(canUseSportAuthority(actor,{seriesCode:'INT',stageId},'registrations.create')).toBe(false);
  expect(canUseSportAuthority(actor,{seriesCode:'KZ',stageId:'other'},'registrations.create')).toBe(true);
  // Composite PK rejects duplicates; all foreign keys must identify actual rows.
  await expect(db.userStageRoleGrant.create({data:{userId,roleId,stageId}})).rejects.toMatchObject({code:'P2002'});
  await expect(db.userSeriesRoleGrant.create({data:{userId,roleId,seriesCode:'KZ'}})).rejects.toMatchObject({code:'P2002'});
  await expect(db.userStageRoleGrant.create({data:{userId,roleId,stageId:'missing-stage'}})).rejects.toMatchObject({code:'P2003'});
  await expect(db.userSeriesRoleGrant.create({data:{userId,roleId:'missing-role',seriesCode:'RU'}})).rejects.toMatchObject({code:'P2003'});
  await db.stage.delete({where:{id:stageId}});
  expect(await db.userStageRoleGrant.count({where:{userId}})).toBe(0);
  expect(canUseSportAuthority(await load(),{seriesCode:'RU',stageId},'registrations.create')).toBe(false);
  await db.userSeriesRoleGrant.create({data:{userId,roleId,seriesCode:ids.foreignSeries}});
  await db.competitionSeries.delete({where:{code:ids.foreignSeries}});
  expect(await db.userSeriesRoleGrant.count({where:{seriesCode:ids.foreignSeries}})).toBe(0);
  await db.userStageRoleGrant.create({data:{userId,roleId,stageId:ids.foreignStage}});
  await db.role.delete({where:{id:roleId}});
  expect(await db.userSeriesRoleGrant.count({where:{userId}})).toBe(0);
  expect(await db.userStageRoleGrant.count({where:{userId}})).toBe(0);
  expect(canUseSportAuthority(await load(),{seriesCode:'KZ',stageId:'other'},'registrations.create')).toBe(false);
  await db.role.create({data:{id:roleId,key:roleId,name:'Synthetic scoped judge',permissions:{}}});
  await db.userSeriesRoleGrant.create({data:{userId,roleId,seriesCode:'RU'}});
  await db.userStageRoleGrant.create({data:{userId,roleId,stageId:ids.foreignStage}});
  await db.user.delete({where:{id:userId}});
  expect(await db.userSeriesRoleGrant.count({where:{userId}})).toBe(0);expect(await db.userStageRoleGrant.count({where:{userId}})).toBe(0);
 });
});
