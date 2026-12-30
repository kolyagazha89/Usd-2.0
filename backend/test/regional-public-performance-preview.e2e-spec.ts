import {jest} from '@jest/globals';
import {PrismaService} from '../src/prisma/prisma.service';
import {Prisma} from '../src/generated/prisma/client';
import {readRegionalPerformancePreview} from '../src/competition-contexts/regional-public-performance-preview';
import {readPublicRegionalPerformance} from '../src/competition-contexts/public-regional-performance-read';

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
 it('public partial display uses actual current consent before rows/counts and removes merged sources',async()=>{
  const publicGate='USD_PUBLIC_PERFORMANCE_RELEASE',publicAllow='USD_PUBLIC_PERFORMANCE_SERIES_CODES';
  const env={gate:process.env[publicGate],allow:process.env[publicAllow]};
  const doc='legal-document-photoProfileConsent-synthetic-current';
  const version='publication-v1@'+doc;
  const legal={legalApproved:true,legalVersion:'2',documents:{photoProfileConsent:{url:'/test/consent',targetId:doc}}};
  const consent={isPublic:true,publicationConsent:{identity:true,results:true},publicationConsentAt:date,publicationConsentVersion:version};
  const bind=async(code:string,person:string)=>{
   const id='perf-'+code;
   await db.car.update({where:{id},data:{participantId:person}});
   await db.registration.update({where:{id},data:{participantId:person}});
  };
  try{
   delete process.env[publicGate];await expect(readPublicRegionalPerformance(db,scope(),'RESULTS')).rejects.toMatchObject({status:404});
   process.env[publicGate]='ISOLATED_PUBLIC_CONSENTED_PERFORMANCE_READ_V1';
   process.env[publicAllow]='USD_BY,INT';
   await expect(readPublicRegionalPerformance(db,scope(),'RESULTS')).rejects.toMatchObject({status:404});
   await db.siteSettings.update({where:{id:'default'},data:{legal}});
   await db.participant.create({data:{id:'perf-authorized',firstName:'Consented',lastName:'Athlete',...consent}});
   await db.participant.create({data:{id:'perf-restricted',firstName:'Restricted',lastName:'Athlete',...consent,publicationRestrictions:'no publication'}});
   await db.participant.create({data:{id:'perf-merged',firstName:'Merged',lastName:'Athlete',...consent}});
   await db.participantMergeRedirect.create({data:{sourceId:'perf-merged',targetId:'perf-authorized',mergedByUserId:actor.sub,recovery:{}}});
   await bind('by-normal','perf-authorized');await bind('by-hidden','perf-authorized');await bind('by-BassRace150','perf-restricted');await bind('by-bad-record','perf-merged');await bind('int-normal','perf-authorized');
   // Malformed consenting name must stay outside the page, not poison it.
   for(const malformed of ['a\u001b','a\u200d','a'.repeat(161),'😀'.repeat(81)]){
    await db.participant.update({where:{id:'perf-restricted'},data:{firstName:malformed,publicationRestrictions:null}});
    expect((await readPublicRegionalPerformance(db,scope(),'RESULTS')).items.map(row=>row.classCode).sort()).toEqual(['hidden','normal']);
   }
   await db.participant.update({where:{id:'perf-restricted'},data:{firstName:'Restricted',publicationRestrictions:'no publication'}});
   const result=await readPublicRegionalPerformance(db,scope(),'RESULTS');
   expect(result).toMatchObject({complete:false,officialProtocol:false,publicActivationAuthorized:false,pagination:{page:1,limit:50,hasMore:false,windowLimitReached:false}});
   expect(result.items.map(row=>row.classCode).sort()).toEqual(['hidden','normal']);
   expect(result.items.every(row=>row.athlete.firstName==='Consented')).toBe(true);
   const records=await readPublicRegionalPerformance(db,scope(),'RECORDS');
   expect(records.items).toEqual([{classCode:'normal',className:'normal',directionName:'SPL',value:'151.000',unit:'DB',isCurrent:false,athlete:{firstName:'Consented',lastName:'Athlete'}}]);
   expect(records.pagination).toEqual({page:1,limit:50,hasMore:false,windowLimitReached:false});
   expect(JSON.stringify({result,records})).not.toMatch(/Restricted|Merged|Private|Secret|SECRET|perf-authorized|publicationConsent/);
   await expect(readPublicRegionalPerformance(db,scope('RU','perf-ru-season','perf-ru-stage'),'RESULTS')).rejects.toMatchObject({status:404});
   expect((await readPublicRegionalPerformance(db,scope('INT','perf-int-season','perf-int-stage'),'RESULTS')).items).toMatchObject([{value:'175.000'}]);
   // Old consent with the same immutable document remains valid; replacing
   // document, denying results, or closing profile removes counts as well.
   await db.participant.update({where:{id:'perf-authorized'},data:{publicationConsent:{identity:'true',results:true}}});
   expect((await readPublicRegionalPerformance(db,scope(),'RESULTS')).items).toEqual([]);
   await db.participant.update({where:{id:'perf-authorized'},data:{publicationConsent:{identity:true,results:false}}});
   expect((await readPublicRegionalPerformance(db,scope(),'RESULTS')).items).toEqual([]);
   await db.participant.update({where:{id:'perf-authorized'},data:{publicationConsent:{identity:true,results:true},isPublic:false}});
   expect((await readPublicRegionalPerformance(db,scope(),'RECORDS')).items).toEqual([]);
   await db.participant.update({where:{id:'perf-authorized'},data:{isPublic:true}});
   await db.siteSettings.update({where:{id:'default'},data:{legal:{...legal,documents:{photoProfileConsent:{url:'/new',targetId:'legal-document-photoProfileConsent-synthetic-replaced'}}}}});
   expect((await readPublicRegionalPerformance(db,scope(),'RESULTS')).items).toEqual([]);
  }finally{if(env.gate===undefined)delete process.env[publicGate];else process.env[publicGate]=env.gate;if(env.allow===undefined)delete process.env[publicAllow];else process.env[publicAllow]=env.allow;}
 });

 it('bounds a 1,050-row public window and rehearses the actual page query plan',async()=>{
  const publicGate='USD_PUBLIC_PERFORMANCE_RELEASE',publicAllow='USD_PUBLIC_PERFORMANCE_SERIES_CODES';
  const env={gate:process.env[publicGate],allow:process.env[publicAllow]},doc='legal-document-photoProfileConsent-synthetic-current';
  try{
   process.env[publicGate]='ISOLATED_PUBLIC_CONSENTED_PERFORMANCE_READ_V1';process.env[publicAllow]='USD_BY';
   await db.siteSettings.update({where:{id:'default'},data:{legal:{legalApproved:true,legalVersion:'2',documents:{photoProfileConsent:{url:'/test/consent',targetId:doc}}}}});
   await db.participant.update({where:{id:'perf-authorized'},data:{isPublic:true,publicationConsent:{identity:true,results:true},publicationConsentVersion:'publication-v1@'+doc}});
   const ids=Array.from({length:1050},(_,i)=>'perf-load-'+i);
   await db.car.createMany({data:ids.map(id=>({id,participantId:'perf-authorized',brand:'Synthetic',model:'Load fixture',registrationNumber:'LOAD-'+id}))});
   await db.carConfiguration.createMany({data:ids.map(id=>({id,carId:id,name:'Synthetic'}))});
   await db.carConfigurationVersion.createMany({data:ids.map(id=>({id,configurationId:id,version:1}))});
   await db.registration.createMany({data:ids.map((id,i)=>({id,participantId:'perf-authorized',carId:id,stageId:'perf-by-stage',participantNumber:100+i,configurationVersionId:id,configurationSnapshot:{},source:'PRE_REGISTRATION'}))});
   await db.registrationNumber.createMany({data:ids.map((id,i)=>({id,registrationId:id,stageId:'perf-by-stage',number:100+i,isPrimary:true}))});
   await db.registrationClass.createMany({data:ids.map(id=>({id,registrationId:id,classId:'perf-class-normal',numberId:id}))});
   await db.result.createMany({data:ids.map((id,i)=>({id,registrationId:id,registrationClassId:id,value:151,unit:'DB',place:100+i}))});
   const plans:unknown[]=[];
   const instrumented={$transaction:(fn:any,options:any)=>db.$transaction(async tx=>{
    const model=new Proxy(tx,{get(target,key){
     if(key==='$queryRaw')return async (q:Prisma.Sql|TemplateStringsArray,...values:unknown[])=>{
      if('text' in q&&q.text.includes('person."firstName"')&&q.text.includes('LIMIT')){
       const plan=await tx.$queryRaw(Prisma.sql`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${q}`);
       plans.push(plan);
      }
      return tx.$queryRaw(q,...values);
     };
     const v=Reflect.get(target,key);return typeof v==='function'?v.bind(target):v;
    }});
    return fn(model);
   },options)} as any;
   const page1=await readPublicRegionalPerformance(instrumented,scope(),'RESULTS');
   const last=await readPublicRegionalPerformance(instrumented,scope('USD_BY','perf-by-season','perf-by-stage',20),'RESULTS');
   expect(page1.items).toHaveLength(50);expect(page1.pagination).toMatchObject({hasMore:true,windowLimitReached:false});
   expect(last.items).toHaveLength(50);expect(last.pagination).toMatchObject({hasMore:false,windowLimitReached:true});
   expect(JSON.stringify({page1,last})).not.toContain('perf-load-');
   await expect(readPublicRegionalPerformance(instrumented,scope('USD_BY','perf-by-season','perf-by-stage',21),'RESULTS')).rejects.toMatchObject({status:400});
   expect(plans).toHaveLength(2);expect(JSON.stringify(plans)).toContain('Execution Time');
   for(const plan of plans as any[]){
    const data=plan[0]['QUERY PLAN'][0];
    expect(data.Plan['Actual Rows']).toBe(51);
    // Keep an observed plan execution time in test output, without relying on
    // machine-specific latency as a correctness assertion.
    console.log('regional public performance synthetic query plan ms:',data['Execution Time']);
   }
  }finally{if(env.gate===undefined)delete process.env[publicGate];else process.env[publicGate]=env.gate;if(env.allow===undefined)delete process.env[publicAllow];else process.env[publicAllow]=env.allow;}
 });

});
