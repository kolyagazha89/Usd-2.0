// A second independent incremental rehearsal. Only the exact empty loopback
// fixture name used by the earlier catalogue migration is accepted.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const backend=fileURLToPath(new URL('../backend/',import.meta.url)),require=createRequire(path.join(backend,'package.json'));
const {Client}=require('pg');
const url=new URL(process.env.DATABASE_URL??'postgresql://invalid/');
assert.equal(url.protocol,'postgresql:');assert.ok(['127.0.0.1','localhost'].includes(url.hostname));
assert.equal(url.pathname,'/usd_studio_catalog_test');assert.equal(url.search,'');assert.equal(url.hash,'');
const stage1=spawnSync(process.execPath,[fileURLToPath(new URL('./qa-studio-catalog-upgrade.mjs',import.meta.url))],{stdio:'inherit',timeout:120000});
assert.equal(stage1.status,0,'populated stage-1 rehearsal must pass');
const pg=new Client({connectionString:url.href});await pg.connect();
const pin='20261225210000_studio_registry_authority';
const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'usd-studio-registry-upgrade-'));
const migrations=path.join(temporary,'migrations');
const tables=['SiteSettings','StudioApplication','StudioWorkComment','StudioWorkReaction','StudioCommentReaction','User','StudioCatalogEntry'];
const snapshot=async()=>{
 const result=[];
 for(const name of tables){
  const rows=(await pg.query(`SELECT to_jsonb(row) AS row FROM "${name}" row ORDER BY to_jsonb(row)::text`)).rows;
  const filenode=(await pg.query('SELECT pg_relation_filenode($1::regclass)::text AS node',['"'+name+'"'])).rows[0].node;
  result.push({rows,filenode});
 }
 return result;
};
try{
 assert.equal((await pg.query(`SELECT to_regclass('"StudioRegistry"') AS rel`)).rows[0].rel,null);
 const before=await snapshot();
 // Rehearse exactly the dormant-authority migration, not any future
 // canonical writer or social migrations. They have their own acceptance.
 await fs.mkdir(migrations);await fs.symlink(path.join(backend,'node_modules'),path.join(temporary,'node_modules'));
 const source=path.join(backend,'prisma/migrations');
 const entries=await fs.readdir(source,{withFileTypes:true});
 assert.ok(entries.some(entry=>entry.isDirectory()&&entry.name===pin),'pinned authority migration must exist');
 for(const entry of entries){
  if((entry.isDirectory()&&entry.name<=pin)||entry.name==='migration_lock.toml')
   await fs.cp(path.join(source,entry.name),path.join(migrations,entry.name),{recursive:entry.isDirectory()});
 }
 const config=path.join(temporary,'prisma.config.ts');
 await fs.writeFile(config,"import {defineConfig} from 'prisma/config'; export default defineConfig({schema:"+JSON.stringify(path.join(backend,'prisma/schema.prisma'))+",migrations:{path:"+JSON.stringify(migrations)+"},datasource:{url:process.env.DATABASE_URL!}});");
 const migration=spawnSync(path.join(backend,'node_modules/.bin/prisma'),['migrate','deploy','--config',config],{cwd:temporary,env:{...process.env,DATABASE_URL:url.href,PRISMA_HIDE_UPDATE_MESSAGE:'1'},encoding:'utf8',timeout:100000});
 if(migration.status!==0)throw Error('Local registry migration failed: '+(migration.stderr??'').slice(-4000));
 const applied=(await pg.query('SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name')).rows.map(row=>row.migration_name);
 assert.equal(applied.at(-1),pin,'stage-2 proof is scoped to the pinned migration');
 assert.deepEqual(await snapshot(),before,'dormant migration never rewrites the canonical or legacy projection rows');
 const initial=(await pg.query(`SELECT registry."studioId",registry.active,registry."legacySnapshot",registry.payload,entry.payload AS source
  FROM "StudioRegistry" registry JOIN "StudioCatalogEntry" entry ON entry."studioId"=registry."studioId" ORDER BY registry."studioId"`)).rows;
 assert.equal(initial.length,261);assert.ok(initial.every(row=>!row.active));
 for(const row of initial){assert.deepEqual(row.legacySnapshot,row.source);assert.deepEqual(row.payload,row.source);}
 assert.equal((await pg.query('SELECT count(*)::int AS n FROM "StudioCatalogueReadSource"')).rows[0].n,
  (await pg.query('SELECT count(*)::int AS n FROM "StudioCatalogEntry"')).rows[0].n);
 // The new dormant FK must not add an account-deletion restriction. A
 // synthetic accepted app's generic database cascade remains unchanged.
 await pg.query('BEGIN');
 const deleted=(await pg.query(`DELETE FROM "User" WHERE id='qa-owner-259' RETURNING id`)).rowCount;assert.equal(deleted,1);
 assert.equal((await pg.query(`SELECT count(*)::int AS n FROM "StudioRegistry" WHERE "applicationId"='00000000-0000-4000-8000-000000000167'`)).rows[0].n,0);
 assert.equal((await pg.query('SELECT count(*)::int AS n FROM "StudioRegistry"')).rows[0].n,260);
 await pg.query('ROLLBACK');
 assert.deepEqual(await snapshot(),before);assert.equal((await pg.query('SELECT count(*)::int AS n FROM "StudioRegistry"')).rows[0].n,261);
 // Ordinary SQL cannot flip an authority without the explicit cutover guard.
 await assert.rejects(pg.query(`UPDATE "StudioRegistry" SET active=true,"activatedAt"=now() WHERE "studioId"='studio-a0000000-0000-4000-8000-000000000001'`),/cutover has not been explicitly authorized/);
 assert.equal((await pg.query('SELECT count(*)::int AS n FROM "StudioRegistry" WHERE active')).rows[0].n,0);
 console.log('PASS PG18 incremental dormant registry: 261 exact owner rows, no activation, no canonical rewrites/filenode changes, dormant user cascade preserved, unapproved activation blocked.');
}finally{await pg.end();await fs.rm(temporary,{recursive:true,force:true});}
