import {jest} from '@jest/globals';
import {PrismaService} from '../src/prisma/prisma.service';
import {readRegionalPerformancePreview} from '../src/competition-contexts/regional-public-performance-preview';

jest.setTimeout(30000);
const suite=process.env.USD_REGIONAL_PERFORMANCE_PREVIEW_TEST==='1'?describe:describe.skip;
suite('anonymous regional performance preview with PostgreSQL 18',()=>{
 let db:PrismaService;
 const actor={sub:'perf-admin',role:'ADMIN',sportAuthorityMode:'LEGACY_RU'} as const;
 const gate='USD_PUBLIC_SCOPE_PREVIEW_RELEASE',original=process.env[gate];
 const date=new Date('2097-01-01T10:00:00Z');
 const scope=(seriesCode='USD_BY',seasonId='perf-by-season',stageId='perf-by-stage',page=1)=>({seriesCode,seasonId,stageId,page});
 const read=(kind:'RESULTS'|'RECORDS',input=scope())=>readRegionalPerformancePreview(db,actor,input,kind);
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_regional_performance_preview'||url.search||url.hash)throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();
  const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;
  if(server.database!=='usd_regional_performance_preview'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.season.count()||await db.participant.count())throw Error('Verified dedicated empty PostgreSQL 18 database required');
  process.env[gate]='ISOLATED_PUBLIC_PROJECTION_PREVIEW_V1';
  await db.user.create({data:{id:actor.sub,email:'perf-admin@example.invalid',passwordHash:'fixture',role:'ADMIN',emailVerifiedAt:date}});
  await db.country.create({data:{code:'BY',name:'Synthetic Belarus',currencyCode:'BYN',isEnabled:true}});
  await db.competitionSeries.create({data:{code:'USD_BY',name:'Synthetic BY',countryCode:'BY',kind:'NATIONAL',isEnabled:true}});
  await db.competitionSeries.update({where:{code:'INT'},data:{isEnabled:true}});
  for(const [id,seriesCode,year,host] of [['by','USD_BY',2097,'BY'],['ru',null,2096,'BY'],['int','INT',2095,'RU']] as const){
    const seasonId='perf-'+id+'-season',stageId='perf-'+id+'-stage';
    await db.season.create({data:{id:seasonId,seriesCode,year,name:seasonId,status:'ACTIVE',isActive:true}});
    await db.stage.create({data:{id:stageId,seasonId,name:stageId,stageNumber:1,date,status:'COMPLETED',resultsPublishedAt:date,hostCountryCode:host}});
  }
  await db.participant.create({data:{id:'perf-person',firstName:'PrivatePerson',lastName:'SecretPerson',isPublic:false}});
  await db.direction.create({data:{id:'perf-direction',name:'SPL'}});
  for(const code of ['normal','hidden','BassRace150','bad-reg','bad-number','bad-record','pending']){
   await db.class.create({data:{id:'perf-class-'+code,code,name:code,directionId:'perf-direction'}});
  }
  for(const [series,code,num,value] of [
   ['by','normal',1,151],['by','hidden',2,152],['by','BassRace150',3,153],['by','bad-reg',4,154],['by','bad-number',5,155],['by','bad-record',6,156],['by','pending',7,157],['ru','normal',1,165],['int','normal',1,175],
  ] as const){
    const id='perf-'+series+'-'+code,stageId='perf-'+series+'-stage';
    await db.car.create({data:{id,participantId:'perf-person',brand:'PrivateBrand',model:'PrivateCar',registrationNumber:'SECRET-PLATE'}});
    await db.carConfiguration.create({data:{id,carId:id,name:'PrivateConfig'}});
    await db.carConfigurationVersion.create({data:{id,configurationId:id,version:1}});
    await db.registration.create({data:{id,participantId:'perf-person',carId:id,stageId,participantNumber:num,configurationVersionId:id,configurationSnapshot:{},source:'PRE_REGISTRATION'}});
    await db.registrationNumber.create({data:{id,registrationId:id,stageId,number:num,isPrimary:true}});
    await db.registrationClass.create({data:{id,registrationId:id,classId:'perf-class-'+code,numberId:id}});
    await db.result.create({data:{id,registrationId:id,registrationClassId:id,value,unit:'DB',place:1,notes:'SecretNotes',isHistorical:code==='pending',verificationStatus:code==='pending'?'PENDING':'NOT_REQUIRED'}});
    await db.record.create({data:{id:'record-'+id,seriesCode:series==='by'?'USD_BY':series==='int'?'INT':null,classId:'perf-class-'+code,resultId:id,stageId,seasonId:'perf-'+series+'-season',value,unit:'DB',achievedAt:date,isCurrent:false}});
  }
  // Individually valid foreign keys, contradictory across the graph.
  await db.result.update({where:{id:'perf-by-bad-reg'},data:{registrationId:'perf-ru-normal'}});
  await db.registrationClass.update({where:{id:'perf-by-bad-number'},data:{numberId:'perf-ru-normal'}});
  await db.record.update({where:{id:'record-perf-by-bad-record'},data:{seasonId:'perf-ru-season'}});
  await db.siteSettings.upsert({where:{id:'default'},update:{catalogs:{recordVisibility:{'perf-class-hidden':false}}},create:{id:'default',legal:{},branding:{},homepage:{},stream:{},liveResults:{},navigation:{},contacts:{},social:{},seo:{},footer:{},registration:{},catalogs:{recordVisibility:{'perf-class-hidden':false}}}});
 });
 afterAll(async()=>{if(original===undefined)delete process.env[gate];else process.env[gate]=original;if(db)await db.$disconnect();});
 it('requires exact enabled scope, publication and current central authority',async()=>{
  for(const input of [scope('RU'),scope('INT'),scope('USD_BY','perf-ru-season','perf-ru-stage'),scope('USD_BY','perf-by-season','perf-int-stage')])await expect(read('RESULTS',input)).rejects.toMatchObject({status:404});
  await db.stage.update({where:{id:'perf-by-stage'},data:{resultsPublishedAt:null}});
  try{await expect(read('RECORDS')).rejects.toMatchObject({status:404});}finally{await db.stage.update({where:{id:'perf-by-stage'},data:{resultsPublishedAt:date}});}
  await db.country.update({where:{code:'BY'},data:{isEnabled:false}});
  try{await expect(read('RESULTS')).rejects.toMatchObject({status:404});}finally{await db.country.update({where:{code:'BY'},data:{isEnabled:true}});}
  await db.country.create({data:{code:'ZZ',name:'Malformed registry test',currencyCode:'USD',isEnabled:true}});
  await db.stage.update({where:{id:'perf-by-stage'},data:{hostCountryCode:'ZZ'}});
  try{await expect(read('RESULTS')).rejects.toMatchObject({status:404});}finally{await db.stage.update({where:{id:'perf-by-stage'},data:{hostCountryCode:'BY'}});}
  await db.user.update({where:{id:actor.sub},data:{isActive:false}});
  try{await expect(read('RESULTS')).rejects.toMatchObject({status:403});}finally{await db.user.update({where:{id:actor.sub},data:{isActive:true}});}
 });
 it('filters malformed lineage and records before count; numeric anonymous projection only',async()=>{
  await db.result.update({where:{id:'perf-by-pending'},data:{isHistorical:false}});
  const scores=await read('RESULTS'),records=await read('RECORDS');
  expect(scores.items.map(r=>r.classCode).sort()).toEqual(['BassRace150','bad-record','hidden','normal'].sort());
  expect(scores.pagination.total).toBe(4);
  expect(records.items).toEqual([{classCode:'normal',className:'normal',directionName:'SPL',value:'151.000',unit:'DB',isCurrent:false}]);
  expect(records.pagination.total).toBe(1);
  expect(JSON.stringify({scores,records})).not.toMatch(/Private|Secret|SECRET|perf-person|perf-by-normal/);
  expect((await read('RECORDS',scope('RU','perf-ru-season','perf-ru-stage'))).items).toMatchObject([{value:'165.000'}]);
  expect((await read('RECORDS',scope('INT','perf-int-season','perf-int-stage'))).items).toMatchObject([{value:'175.000'}]);
  expect((await read('RECORDS',scope('USD_BY','perf-by-season','perf-by-stage',2))).items).toEqual([]);
 });
});
