// Exact current 167 only, synthetic native fixture; never a deployed history approval.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readdir,readFile,realpath,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const expected='f82b8a51ee08399baf0bb17c3bf959f3160dee4656a96e85595e3641313e24c5';
const lock='99836963713b4f5b269ad49af0ed3d7b0b2e336115c2f92dc9ac683d139d0900';
const hash=(h,b)=>createHash(h).update(b).digest('hex');
async function plain(p){const s=await lstat(p);assert.ok(s.isFile()&&!s.isSymbolicLink()&&!(s.mode&0o111)&&s.size>0&&s.size<=2*1024*1024,'Unexpected migration file');return readFile(p);}
export async function assertExactUtc167Source(){
 const root=await realpath(fileURLToPath(new URL('../../prisma/migrations/',import.meta.url)));
 const names=(await readdir(root)).sort();assert.equal(names.length,168);assert.ok(names.includes('migration_lock.toml'));assert.equal(hash('sha256',await plain(join(root,'migration_lock.toml'))),lock);
 const rows=[];let total=0;
 for(const name of names.filter(n=>n!=='migration_lock.toml')){assert.match(name,/^[0-9]{14}_[a-z0-9_]+$/);const folder=join(root,name),info=await lstat(folder);assert.ok(info.isDirectory()&&!info.isSymbolicLink());assert.deepEqual(await readdir(folder),['migration.sql']);const bytes=await plain(join(folder,'migration.sql'));total+=bytes.length;assert.ok(total<=32*1024*1024);rows.push([name,'100644',hash('sha1',Buffer.concat([Buffer.from(`blob ${bytes.length}\0`),bytes])),hash('sha256',bytes)]);}
 assert.equal(rows.length,167);assert.equal(hash('sha256',Buffer.from(JSON.stringify(rows))),expected,'Exact current 167 source pin mismatch');assert.deepEqual((await readdir(root)).sort(),names);return rows;
}
export async function assertExactUtc167History(client){
 const rows=await assertExactUtc167Source();const actual=(await client.query('SELECT migration_name,checksum,finished_at IS NOT NULL AS finished,rolled_back_at IS NOT NULL AS rolledback FROM public."_prisma_migrations" ORDER BY migration_name COLLATE "C"')).rows;
 assert.deepEqual(actual,rows.map(r=>({migration_name:r[0],checksum:r[3],finished:true,rolledback:false})), 'Exact fresh synthetic 167 migration history required');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){await assertExactUtc167Source();console.log('PASS EXACT UTC167 SYNTHETIC SOURCE ONLY');}
