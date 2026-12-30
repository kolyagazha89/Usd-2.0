import {describe,it,expect} from '@jest/globals';
import {PrismaService} from '../src/prisma/prisma.service';
import {inspectSeasonYearIndexes} from '../src/competition-contexts/season-year-preflight';

const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('actual season year preflight index catalog on disposable PostgreSQL 18',()=>{
 it('recognizes valid expression and renamed global key, fails closed if named expression becomes partial; rolls back only synthetic DDL',async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_scope_test'||url.search||url.hash)throw Error('Use an empty disposable loopback database');
  const db=new PrismaService();
  const rollback=new Error('Synthetic season index evidence rollback');
  try{
   await db.$connect();
   const [version]=await db.$queryRaw<{version:string}[]>`SELECT current_setting('server_version_num') AS version`;
   if(!version.version.startsWith('18')||await db.season.count()||await db.stage.count()||await db.participant.count())throw Error('Empty PostgreSQL 18 fixture required');
   expect(await inspectSeasonYearIndexes(db)).toEqual({globalKey:true,normalizedKey:true});
   try{
    await db.$transaction(async tx=>{
     // Deliberately test arbitrary naming without losing the constraint.
     await tx.$executeRaw`ALTER INDEX "Season_year_key" RENAME TO "Season_legacy_renamed_fixture_key"`;
     expect(await inspectSeasonYearIndexes(tx)).toEqual({globalKey:true,normalizedKey:true});
     await tx.$executeRaw`DROP INDEX "Season_legacy_renamed_fixture_key"`;
     expect(await inspectSeasonYearIndexes(tx)).toEqual({globalKey:false,normalizedKey:true});
     await tx.$executeRaw`DROP INDEX "Season_effectiveSeries_year_key"`;
     await tx.$executeRaw`CREATE UNIQUE INDEX "Season_effectiveSeries_year_key" ON "Season" (COALESCE("seriesCode",'RU'),"year") WHERE year>=2000`;
     await expect(inspectSeasonYearIndexes(tx)).rejects.toMatchObject({response:{code:'SPORT_SEASON_YEAR_SCHEMA_NOT_READY'}});
     throw rollback;
    });
    throw Error('Expected rollback of synthetic index test');
   }catch(error){if(error!==rollback)throw error}
   expect(await inspectSeasonYearIndexes(db)).toEqual({globalKey:true,normalizedKey:true});
  }finally{await db.$disconnect()}
 });
});
