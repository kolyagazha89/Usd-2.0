import {describe,it,expect} from '@jest/globals';
import {PrismaService} from '../src/prisma/prisma.service';
import {lockEntryFeeIdentityRead,lockEntryFeeIdentityWrite} from '../src/entry-fees/entry-fee-identity-lock';

const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('entry fee identity barrier, two disposable PostgreSQL 18 connections',()=>{
 it('permits concurrent financial readers but excludes merge writer, then excludes financial reader while merge writes',async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_scope_test'||url.search||url.hash)throw Error('Use an empty disposable loopback database');
  const a=new PrismaService(),b=new PrismaService();
  try{
   await a.$connect();await b.$connect();
   const [version]=await a.$queryRaw<{version:string}[]>`SELECT current_setting('server_version_num') AS version`;
   if(!version.version.startsWith('18')||await a.season.count()||await a.stage.count())throw Error('Empty PostgreSQL 18 fixture required');
   await a.$transaction(async tx=>{
    await lockEntryFeeIdentityRead(tx);
    await b.$transaction(async other=>{
      const [reader]=await other.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock_shared(hashtext('usd-entry-fee-identity-v1'),1) AS locked`;
      const [writer]=await other.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock(hashtext('usd-entry-fee-identity-v1'),1) AS locked`;
      expect([reader.locked,writer.locked]).toEqual([true,false]);
    });
   });
   await b.$transaction(async tx=>{
    await lockEntryFeeIdentityWrite(tx);
    await a.$transaction(async other=>{
      const [reader]=await other.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock_shared(hashtext('usd-entry-fee-identity-v1'),1) AS locked`;
      const [catalog]=await other.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock(hashtext('usd-catalog-admission-v1'),1) AS locked`;
      expect([reader.locked,catalog.locked]).toEqual([false,true]);
    });
   });
  }finally{await a.$disconnect();await b.$disconnect()}
 });
});
