import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readdirSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import type {Client} from 'pg';

/** Dedicated native rehearsal must use every exact checked-in migration.
 * An additive migration must not require changing a hard-coded count; a
 * missing, extra, renamed, modified or unfinished migration still fails.
 * Only fixtures that have already verified dedicated loopback/empty DB call this.
 */
export async function assertExactNativeMigrationHistory(raw:Client){
 const directory=resolve('prisma/migrations');
 const expected=readdirSync(directory,{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>{
  const bytes=readFileSync(resolve(directory,entry.name,'migration.sql'));
  return {migration_name:entry.name,checksum:createHash('sha256').update(bytes).digest('hex')};
 }).sort((a,b)=>a.migration_name<b.migration_name?-1:a.migration_name>b.migration_name?1:0);
 assert.ok(expected.length>0);
 const actual=(await raw.query<{migration_name:string;checksum:string;complete:boolean}>('SELECT migration_name, checksum, finished_at IS NOT NULL AND rolled_back_at IS NULL AS complete FROM "_prisma_migrations" ORDER BY migration_name')).rows;
 assert.ok(actual.every(row=>row.complete===true),'migration history must contain only completed exact migrations');
 // Jest VM and native pg/fs arrays may originate in different realms. Compare
 // the exact sorted canonical scalar tuples, not realm-specific prototypes.
 assert.equal(JSON.stringify(actual.map(({migration_name,checksum})=>({migration_name,checksum})).sort((a,b)=>a.migration_name<b.migration_name?-1:a.migration_name>b.migration_name?1:0)),JSON.stringify(expected),'native rehearsal migration history must match the candidate SQL exactly');
 return expected.length;
}
