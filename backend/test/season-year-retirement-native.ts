import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {Client} from 'pg';
import type {Prisma} from '../src/generated/prisma/client';
import {PrismaService} from '../src/prisma/prisma.service';
import {createRussianSeasonByYear,ensureRussianSeasonByYear,findRussianSeasonByYear} from '../src/common/season-year-scope';
import {inspectSeasonYearIndexes} from '../src/competition-contexts/season-year-preflight';
import {inspectScopedSeasonYearWriteContract} from '../src/competition-contexts/scoped-season-draft';

const migration='20261231106000_season_year_key_retirement';
const pin='dea9d28cd84d897e9379e45e5ff04068f8c566fb6c347605da717395d53d0946';
const initialId='contract-legacy-russian';
const initialStage='contract-legacy-stage';
const year=2189;
const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');
if(process.env.USD_SEASON_RETIREMENT_NATIVE_TEST!=='1'||!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_scope_test'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use authorized disposable loopback PG18 usd_country_scope_test only');
const phase=process.argv[2];if(phase!=='before'&&phase!=='after')throw Error('Specify before or after');
const sql=readFileSync(join(process.cwd(),'prisma/migrations',migration,'migration.sql'),'utf8');
assert.equal(createHash('sha256').update(sql).digest('hex'),pin);
const indexes=async(c:Client)=>(await c.query('SELECT i.relname AS name, pg_get_indexdef(x.indexrelid) AS definition FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid WHERE x.indrelid=\'public."Season"\'::regclass ORDER BY i.relname')).rows;
const seasons=async(c:Client)=>(await c.query('SELECT id,year,"seriesCode",name,status::text,"isActive" FROM public."Season" ORDER BY id')).rows;
const stages=async(c:Client)=>(await c.query('SELECT id,"seasonId","stageNumber","hostCountryCode",status::text,"registrationOpen" FROM public."Stage" ORDER BY id')).rows;
const create=async(c:Client,id:string,series:string|null,y=year)=>c.query('INSERT INTO public."Season"(id,year,name,"seriesCode",status,"isActive","updatedAt") VALUES($1,$2,$3,$4,\'DRAFT\',false,now())',[id,y,id,series]);
const expectCode=async(c:Client,run:()=>Promise<unknown>,code:string)=>{
 await c.query('SAVEPOINT expected_failure');try{await assert.rejects(run,(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code===code);}
 finally{await c.query('ROLLBACK TO SAVEPOINT expected_failure');await c.query('RELEASE SAVEPOINT expected_failure');}
};
function assertPostIndexes(before:Awaited<ReturnType<typeof indexes>>,after:Awaited<ReturnType<typeof indexes>>){
 assert.ok(before.some(r=>r.name==='Season_year_key'));assert.ok(before.some(r=>r.name==='Season_effectiveSeries_year_key'));
 assert.deepEqual(after,before.filter(r=>r.name!=='Season_year_key'));
}
// Compile-time proof: the regenerated candidate Prisma client must NOT allow
// a where-unique selector solely by year, while actual scoped code still compiles.
function uniqueTypeProof(){const valid:Prisma.SeasonWhereUniqueInput={id:'season'};void valid;
 // @ts-expect-error Season.year is intentionally no longer unique.
 const invalid:Prisma.SeasonWhereUniqueInput={year:year};void invalid;
}
void uniqueTypeProof;
async function main(){
 const raw=new Client({connectionString:url.toString()});await raw.connect();const db=new PrismaService();
 try{
  const server=(await raw.query("SELECT current_database() db,current_setting('server_version_num')::int version,current_schema() schema")).rows[0];
  assert.equal(server.db,'usd_country_scope_test');assert.ok(server.version>=180000&&server.version<190000);assert.equal(server.schema,'public');
  const history=await raw.query('SELECT migration_name,checksum,finished_at,rolled_back_at FROM "_prisma_migrations" ORDER BY migration_name');
  assert.equal(history.rows.length,phase==='before'?167:168);assert.ok(history.rows.every(r=>r.finished_at!==null&&r.rolled_back_at===null));
  if(phase==='before'){
   assert.deepEqual(await seasons(raw),[]);assert.deepEqual(await stages(raw),[]);
   const before=await indexes(raw);assert.deepEqual(await inspectSeasonYearIndexes(db),{globalKey:true,normalizedKey:true});
   await create(raw,initialId,null);
   await raw.query('INSERT INTO "Stage"(id,"seasonId","stageNumber",name,date,"hostCountryCode",status,"registrationOpen","updatedAt") VALUES($1,$2,1,\'Synthetic legacy\',\'2189-06-01 12:00:00\',\'RU\',\'DRAFT\',false,now())',[initialStage,initialId]);
   const original=await seasons(raw),originalStages=await stages(raw);
   // No ambient timeout: exact migration must fail before changing anything.
   await raw.query('BEGIN');await expectCode(raw,()=>raw.query(sql),'P0001');await raw.query('ROLLBACK');assert.deepEqual(await indexes(raw),before);
   // Real rollback, not a compensating deletion: preserve source IDs, both
   // exact indexes and the original relationship graph.
   await raw.query('BEGIN');try{
    await raw.query("SET LOCAL statement_timeout='30s'");await raw.query(sql);
    assertPostIndexes(before,await indexes(raw));
    assert.deepEqual(await seasons(raw),original);assert.deepEqual(await stages(raw),originalStages);
    await create(raw,'rollback-kz','KZ');await create(raw,'rollback-int','INT');
    await expectCode(raw,()=>create(raw,'duplicate-ru','RU'),'23505');
    await expectCode(raw,()=>create(raw,'duplicate-kz','KZ'),'23505');
    assert.equal((await seasons(raw)).length,3);
   }finally{await raw.query('ROLLBACK');}
   assert.deepEqual(await indexes(raw),before);assert.deepEqual(await seasons(raw),original);assert.deepEqual(await stages(raw),originalStages);
   // The public schema guard must refuse shadow search_path even at bounded timeout.
   await raw.query('BEGIN');try{await raw.query("SET LOCAL statement_timeout='30s'");await raw.query('CREATE SCHEMA contract_shadow');await raw.query('SET LOCAL search_path=contract_shadow,public');await expectCode(raw,()=>raw.query(sql),'P0001');}finally{await raw.query('ROLLBACK');}
   assert.deepEqual(await indexes(raw),before);console.log('PASS precontract exact catalog, no-timeout refusal, transactional drop/rollback, normalized uniqueness and public shadow denial');
  }else{
   assert.equal(history.rows.at(-1)?.migration_name,migration);assert.equal(history.rows.at(-1)?.checksum,pin);
   const idx=await indexes(raw);assert.ok(!idx.some(r=>r.name==='Season_year_key'));assert.ok(idx.some(r=>r.name==='Season_effectiveSeries_year_key'));
   assert.deepEqual(await inspectSeasonYearIndexes(db),{globalKey:false,normalizedKey:true});await inspectScopedSeasonYearWriteContract(db);
   const original=await seasons(raw),originalStages=await stages(raw);assert.deepEqual(original,[{id:initialId,year,seriesCode:null,name:initialId,status:'DRAFT',isActive:false}]);assert.equal(originalStages[0]?.id,initialStage);
   // A narrow inverse is possible before duplicates exist, tested only in rolled-back tx.
   await raw.query('BEGIN');try{await raw.query('LOCK TABLE public."Season" IN ACCESS EXCLUSIVE MODE');await raw.query('CREATE UNIQUE INDEX "Season_year_key" ON public."Season"(year)');assert.ok((await indexes(raw)).some(r=>r.name==='Season_year_key'));}finally{await raw.query('ROLLBACK');}
   assert.deepEqual(await indexes(raw),idx);
   await db.country.create({data:{code:'BY',name:'Synthetic Belarus',currencyCode:'BYN',isEnabled:false}});await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'Synthetic Belarus series',kind:'NATIONAL',isEnabled:false}});
   const createClient=(seriesCode:'KZ'|'INT'|'USD_BY')=>db.season.create({data:{year,name:'Synthetic contract '+seriesCode,seriesCode,status:'DRAFT',isActive:false}});
   const [kz,int,by]=await Promise.all([createClient('KZ'),createClient('INT'),createClient('USD_BY')]);
   assert.equal(await db.season.count({where:{year}}),4);assert.equal((await findRussianSeasonByYear(db,year))?.id,initialId);
   assert.equal((await ensureRussianSeasonByYear(db,{year,name:'Synthetic RU retry'})).id,initialId);
   for(const seriesCode of ['RU',null,'KZ','INT','USD_BY'])await assert.rejects(db.season.create({data:{year,name:'Synthetic duplicate',seriesCode,status:'DRAFT',isActive:false}}),e=>typeof e==='object'&&e!==null&&'code' in e&&e.code==='P2002');
   const [ruP,ruQ]=await Promise.all([ensureRussianSeasonByYear(db,{year:2190,name:'Synthetic RU concurrent'}),ensureRussianSeasonByYear(db,{year:2190,name:'Synthetic RU concurrent'})]);
   assert.equal(ruP.id,ruQ.id);assert.equal(ruP.seriesCode,'RU');
   await assert.rejects(db.season.create({data:{year:2190,name:'Synthetic legacy duplicate',seriesCode:null}}),e=>typeof e==='object'&&e!==null&&'code' in e&&e.code==='P2002');
   await assert.rejects(createRussianSeasonByYear(db,{year:2190,name:'Synthetic RU duplicate'}));
   for(const [s,host] of [[kz,'KZ'],[int,'KZ'],[by,'BY']] as const){
    const stage=await db.stage.create({data:{seasonId:s.id,stageNumber:1,name:'Synthetic isolated '+s.seriesCode,date:new Date('2189-06-01T12:00:00Z'),hostCountryCode:host,status:'DRAFT',registrationOpen:false}});
    assert.equal(stage.seasonId,s.id);assert.equal((await db.stage.findUnique({where:{seasonId_stageNumber:{seasonId:s.id,stageNumber:1}}}))?.id,stage.id);
   }
   assert.equal((await db.stage.findUnique({where:{seasonId_stageNumber:{seasonId:initialId,stageNumber:1}}}))?.id,initialStage);
   const before=await seasons(raw),beforeStages=await stages(raw);
   // Old year-only conflict target cannot operate on this schema. Inverse
   // cannot restore global uniqueness after legitimate same-year rows.
   await raw.query('BEGIN');try{
    await expectCode(raw,()=>raw.query('INSERT INTO public."Season"(id,year,name,"updatedAt") VALUES(\'unsafe-old-writer\',2189,\'unsafe\',now()) ON CONFLICT(year) DO UPDATE SET name=EXCLUDED.name'),'42P10');
    await raw.query('LOCK TABLE public."Season" IN ACCESS EXCLUSIVE MODE');await expectCode(raw,()=>raw.query('CREATE UNIQUE INDEX "Season_year_key" ON public."Season"(year)'),'23505');
   }finally{await raw.query('ROLLBACK');}
   assert.deepEqual(await seasons(raw),before);assert.deepEqual(await stages(raw),beforeStages);assert.deepEqual(await indexes(raw),idx);
   assert.ok((await raw.query('SELECT count(*)::int count FROM "Country" WHERE code=\'BY\' AND NOT "isEnabled"')).rows[0].count===1);
   console.log('PASS exact168 history/strict contract, regenerated scoped client, four same-year graphs, normalized duplicates both RU orders, concurrent RU ensure, inverse boundary and old writer denial');
  }
 }finally{await db.$disconnect();await raw.end();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
