import {jest} from '@jest/globals';
import {PrismaService} from '../src/prisma/prisma.service';
import {ParticipantsService} from '../src/participants/participants.service';
import {ConfigurationsService} from '../src/configurations/configurations.service';

jest.setTimeout(30000);
const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('RU public sporting facts on global participant directory, PostgreSQL 18',()=>{
 const p='public-scope-fixture',actorId=p+'-owner',adminId=p+'-admin';
 const people=[p+'-mixed',p+'-foreign-only',p+'-broken-only'];
 const seasons=['ru','legacy','kz','int'].map(s=>p+'-season-'+s);
 const stages=['ru','legacy','kz','int'].map(s=>p+'-stage-'+s);
 const regs=['ru','legacy','kz','int','foreign-only','broken-only','owner-broken'].map(s=>p+'-reg-'+s);
 const directionId=p+'-direction',classId=p+'-class';
 const date=new Date('2026-09-12T10:00:00Z');
 const document='legal-document-photoProfileConsent-public-scope-fixture';
 const legal={legalVersion:'5',legalApproved:true,documents:{photoProfileConsent:{url:'/test/consent',targetId:document}}};
 let db:PrismaService,safe=false;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_scope_test'||url.search||url.hash)throw Error('Use an empty disposable loopback database');
  db=new PrismaService(); await db.$connect();
  const [version]=await db.$queryRaw<Array<{version:string}>>`SELECT current_setting('server_version_num') AS version`;
  if(!version.version.startsWith('18')||await db.season.count()||await db.stage.count()||await db.participant.count())throw Error('Empty PostgreSQL 18 public profile fixture required');
  safe=true;
  await db.siteSettings.upsert({where:{id:'default'},update:{legal,catalogs:{}},create:{id:'default',legal,catalogs:{},branding:{},homepage:{},stream:{},liveResults:{},navigation:{},contacts:{},social:{},seo:{},footer:{},registration:{}}});
  await db.participant.createMany({data:people.map((id,i)=>({id,firstName:'Synthetic',lastName:'Profile '+i,isPublic:true,publicationConsent:{identity:true,results:true,car:true},publicationConsentAt:date,publicationConsentVersion:'publication-v5@'+document}))});
  await db.user.createMany({data:[{id:actorId,email:`${actorId}@example.invalid`,passwordHash:'synthetic',participantId:people[0],emailVerifiedAt:date},{id:adminId,email:`${adminId}@example.invalid`,passwordHash:'synthetic',role:'ADMIN',emailVerifiedAt:date}]});
  await db.season.createMany({data:seasons.map((id,i)=>({id,name:'Synthetic season '+i,year:[2026,2025,2027,2028][i],seriesCode:['RU',null,'KZ','INT'][i]}))});
  await db.stage.createMany({data:stages.map((id,i)=>({id,seasonId:seasons[i],name:id,stageNumber:i===0?12:1,date,status:'COMPLETED',resultsPublishedAt:date,hostCountryCode:i===0?'KZ':'RU'}))});
  await db.direction.create({data:{id:directionId,name:'Synthetic SPL'}});
  await db.class.create({data:{id:classId,code:'PUBLIC_SCOPE_FIXTURE',name:'Synthetic class',directionId}});
  for(const [i,id] of regs.entries()){
   const stageId=stages[i<4?i:i===4?2:0],participantId=people[i===4?1:i===5?2:0],number=i+1;
   await db.car.create({data:{id,participantId,brand:'Synthetic',model:'Auto',registrationNumber:'PUB-'+i,isPublic:true}});
   await db.carConfiguration.create({data:{id,carId:id,name:'Synthetic configuration'}});
   await db.carConfigurationVersion.create({data:{id,configurationId:id,version:1}});
   await db.registration.create({data:{id,stageId,participantId,carId:id,participantNumber:number,configurationVersionId:id,configurationSnapshot:{legacyImport:true},source:'IMPORT'}});
   await db.registrationNumber.create({data:{id,stageId,registrationId:id,number,isPrimary:true}});
   // These two rows link a valid RU sticker from another registration.
   await db.registrationClass.create({data:{id,registrationId:id,classId,numberId:i>=5?regs[0]:id}});
   await db.result.create({data:{id,registrationId:id,registrationClassId:id,value:i===2?200:155,unit:'DB',place:1,isHistorical:true,verificationStatus:'VERIFIED'}});
  }
 });
 afterAll(async()=>{
  if(!db)return;
  try {if(safe){
   await db.result.deleteMany({where:{id:{in:regs}}});
   await db.registrationClass.deleteMany({where:{id:{in:regs}}});
   await db.registration.deleteMany({where:{id:{in:regs}}});
   await db.car.deleteMany({where:{id:{in:regs}}});
   await db.stage.deleteMany({where:{id:{in:stages}}});
   await db.season.deleteMany({where:{id:{in:seasons}}});
   await db.class.deleteMany({where:{id:classId}});
   await db.direction.deleteMany({where:{id:directionId}});
   await db.user.deleteMany({where:{id:{in:[actorId,adminId]}}});
   await db.participant.deleteMany({where:{id:{in:people}}});
  }}finally{await db.$disconnect();}
 });
 it('preserves global identity/garage and scopes canonical sporting facts, directory appearances and admin registration counts',async()=>{
  const service=new ParticipantsService(db);
  const profile=await service.findOne(people[0]);
  expect(profile.registrations.map(row=>row.id).sort()).toEqual([regs[0],regs[1],regs[6]].sort());
  expect(profile.cars.map(row=>row.id).sort()).toEqual([regs[0],regs[1],regs[2],regs[3],regs[6]].sort());
  expect(profile.registrations.find(row=>row.id===regs[0])?.results.map(row=>row.id)).toEqual([regs[0]]);
  expect(profile.registrations.find(row=>row.id===regs[6])).toMatchObject({classes:[],results:[]});
  expect(profile.registrations[0]).not.toHaveProperty('stageId');
  expect(profile.registrations[0].stage.season).not.toHaveProperty('seriesCode');
  const directory=await service.findPublicDirectory({});
  expect(Object.fromEntries(directory.data.map(row=>[row.id,row.hasUsdAppearances]))).toEqual({[people[0]]:true,[people[1]]:false,[people[2]]:false});
  expect((await service.findPublicDirectory({appearances:'usd',directionId})).data.map(row=>row.id)).toEqual([people[0]]);
  expect((await service.findPublicDirectory({appearances:'community'})).data.map(row=>row.id).sort()).toEqual(people.slice(1).sort());
  const counts=await service.findAllAdmin({user:{sub:adminId,role:'ADMIN'}} as any);
  expect(Object.fromEntries(counts.map(row=>[row.id,row._count.registrations]))).toEqual({[people[0]]:3,[people[1]]:0,[people[2]]:1});
 });
 it('offers only a canonical historical RU final and rejects malformed or foreign exact IDs before confirmation',async()=>{
  const service=new ConfigurationsService(db),request={user:{sub:actorId,role:'PARTICIPANT'}};
  const dto={name:'Final fixture',headUnits:[],audioComponents:[],amplifiers:[],batteries:[],generators:[]};
  expect((await service.final2026Configurations(request)).items.map(row=>row.registrationId)).toEqual([regs[0]]);
  await expect(service.confirmFinal2026Configuration(request,regs[6],dto)).rejects.toMatchObject({status:404});
  // Year remains globally unique in the current expansion. Toggle the synthetic
  // 2026 season only to prove isolation of an otherwise identical foreign final.
  await db.season.update({where:{id:seasons[0]},data:{seriesCode:'KZ'}});
  try {
   expect((await service.final2026Configurations(request)).items).toEqual([]);
   await expect(service.confirmFinal2026Configuration(request,regs[0],dto)).rejects.toMatchObject({status:404});
   expect(await db.historicalConfigurationConfirmation.count()).toBe(0);
  }finally{await db.season.update({where:{id:seasons[0]},data:{seriesCode:'RU'}});}
  const original=await db.registration.findUniqueOrThrow({where:{id:regs[0]}});
  const saved=await service.confirmFinal2026Configuration(request,regs[0],dto);
  expect(saved.registrationId).toBe(regs[0]);
  expect(await db.registration.findUniqueOrThrow({where:{id:regs[0]}})).toEqual(original);
 });
});
