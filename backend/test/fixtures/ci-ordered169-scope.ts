import assert from 'node:assert/strict';
import {Client} from 'pg';
import {PrismaService} from '../../src/prisma/prisma.service';
import {inspectSeasonYearIndexes} from '../../src/competition-contexts/season-year-preflight';
import {inspectScopedSeasonYearWriteContract} from '../../src/competition-contexts/scoped-season-draft';
import {findRussianSeasonByYear,ensureRussianSeasonByYear} from '../../src/common/season-year-scope';
const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');
assert.equal(process.env.CI,'true');assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.USD_ORDERED169_CI_ONLY,'1');assert.equal(process.env.USD_ORDERED_169_NATIVE_TEST,'1');assert.equal(url.hostname,'127.0.0.1');assert.equal(url.port,'5432');assert.equal(url.pathname,'/usd_ordered169_ci_scope');assert.equal(url.username,'postgres');assert.equal(url.search,'');assert.equal(url.hash,'');
async function main(){const db=new PrismaService(),raw=new Client({connectionString:url.toString()});await raw.connect();try{
 const {rows:[identity]}=await raw.query("SELECT current_database() db,current_setting('server_version_num')::int version,current_setting('TimeZone') zone");assert.equal(identity.db,'usd_ordered169_ci_scope');assert.ok(identity.version>=180000&&identity.version<190000);assert.equal(identity.zone,'UTC');assert.equal(await db.season.count(),0);assert.equal(await db.stage.count(),0);assert.deepEqual(await inspectSeasonYearIndexes(db),{globalKey:false,normalizedKey:true});await inspectScopedSeasonYearWriteContract(db);
 await raw.query(`INSERT INTO public."Season"(id,year,name,"seriesCode",status,"isActive","updatedAt") VALUES('ordered-legacy-ru',2189,'Synthetic legacy RU',NULL,'DRAFT',false,'2026-12-31 00:00:00')`);
 await raw.query(`INSERT INTO public."Stage"(id,"seasonId","stageNumber",name,date,"hostCountryCode",status,"registrationOpen","updatedAt") VALUES('ordered-legacy-stage','ordered-legacy-ru',1,'Synthetic stage','2189-06-01 12:00:00','RU','DRAFT',false,'2026-12-31 00:00:00')`);
 await db.country.create({data:{code:'BY',name:'Synthetic Belarus',currencyCode:'BYN',isEnabled:false}});await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'Synthetic BY',kind:'NATIONAL',isEnabled:false}});
 const year=2189,create=(seriesCode:string|null)=>db.season.create({data:{year,name:'Synthetic ordered scope '+seriesCode,seriesCode,status:'DRAFT',isActive:false}});
 assert.equal((await findRussianSeasonByYear(db,year))?.id,'ordered-legacy-ru');assert.equal((await ensureRussianSeasonByYear(db,{year,name:'Synthetic retry'})).id,'ordered-legacy-ru');
 const created=await Promise.all(['KZ','INT','USD_BY'].map(create));assert.equal(await db.season.count({where:{year}}),4);
 for(const series of ['RU',null,'KZ','INT','USD_BY'])await assert.rejects(create(series),e=>typeof e==='object'&&e!==null&&'code' in e&&e.code==='P2002');
 for(const s of created){const stage=await db.stage.create({data:{seasonId:s.id,stageNumber:1,name:'Synthetic scoped',date:new Date('2189-06-01T12:00:00Z'),hostCountryCode:s.seriesCode==='USD_BY'?'BY':'KZ',status:'DRAFT',registrationOpen:false}});assert.equal((await db.stage.findUnique({where:{seasonId_stageNumber:{seasonId:s.id,stageNumber:1}}}))?.id,stage.id);}
 assert.equal((await db.stage.findUnique({where:{seasonId_stageNumber:{seasonId:'ordered-legacy-ru',stageNumber:1}}}))?.id,'ordered-legacy-stage');
 await assert.rejects(raw.query(`INSERT INTO public."Season"(id,year,name,"updatedAt") VALUES('unsafe-old-writer',2189,'unsafe',now()) ON CONFLICT(year) DO UPDATE SET name=EXCLUDED.name`),e=>typeof e==='object'&&e!==null&&'code' in e&&e.code==='42P10');
 assert.equal(await db.season.count({where:{year}}),4);console.log('PASS exact ordered 169 strict catalog, same-year RU/KZ/INT/BY, duplicate denial, scoped stage graph and legacy year-only conflict rejection');
 }finally{await raw.end();await db.$disconnect();}}
main().catch(e=>{console.error(e);process.exitCode=1;});
