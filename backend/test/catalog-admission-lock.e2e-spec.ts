import {describe,it,expect} from '@jest/globals';
import {PrismaService} from '../src/prisma/prisma.service';
import {lockCatalogAdmission,lockCatalogMutation,lockStageCatalogMutation} from '../src/classes/catalog-admission-lock';

const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('catalog admission mutex on two disposable PostgreSQL 18 connections',()=>{
 it('permits shared readers, serializes global writers and prevents same-stage limit races',async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_scope_test'||url.search||url.hash)throw Error('Use an empty disposable loopback database');
  const a=new PrismaService(),b=new PrismaService();
  try{
   await a.$connect();await b.$connect();
   const [version]=await a.$queryRaw<{version:string}[]>`SELECT current_setting('server_version_num') AS version`;
   if(!version.version.startsWith('18')||await a.season.count()||await a.stage.count())throw Error('Empty PostgreSQL 18 fixture required');
   await a.$transaction(async tx=>{
    await lockStageCatalogMutation(tx,'catalog-fixture-stage-a');
    await b.$transaction(async other=>{
      const [same]=await other.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock(hashtext('catalog-fixture-stage-a')) AS locked`;
      const [different]=await other.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock(hashtext('catalog-fixture-stage-b')) AS locked`;
      const [shared]=await other.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock_shared(hashtext('usd-catalog-admission-v1'),1) AS locked`;
      const [exclusive]=await other.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock(hashtext('usd-catalog-admission-v1'),1) AS locked`;
      expect([same.locked,different.locked,shared.locked,exclusive.locked]).toEqual([false,true,true,false]);
    });
   });
   await b.$transaction(async tx=>{
    await lockCatalogMutation(tx);
    await a.$transaction(async other=>{
      const [shared]=await other.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock_shared(hashtext('usd-catalog-admission-v1'),1) AS locked`;
      expect(shared.locked).toBe(false);
    });
   });
   await a.$transaction(async tx=>{await lockCatalogAdmission(tx)});
  }finally{await a.$disconnect();await b.$disconnect()}
 });
});
