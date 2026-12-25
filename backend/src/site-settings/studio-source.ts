import {ConflictException,NotFoundException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import {lockSiteSettings} from './catalog-concurrency';
import {asStudioObject} from './studio-photo-registry';
import {fromStudioApplication} from './studio-placement';

type Db=Prisma.TransactionClient;
export const legacyStudioRows=(value:unknown):Prisma.JsonValue[]=>Array.isArray(value)?value:[];
const unavailable=()=>new NotFoundException('Студия не найдена.');
/** The registry's active bit is monotonic. If active, never look at the old
 * row for truth, including when a publication is hidden or unreadable. */
async function activeRow(tx:Pick<Db,'studioRegistry'>,id:string){
 const entry=await tx.studioRegistry.findUnique({where:{studioId:id},select:{active:true,payload:true}});
 return entry?.active?entry.payload:undefined;
}
export async function sourceStudioRows(tx:Pick<Db,'studioRegistry'|'siteSettings'>,id:string){
 const active=await activeRow(tx,id);
 if(active!==undefined)return [active];
 const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{partners:true}});
 const matches=legacyStudioRows(settings?.partners).filter(row=>asStudioObject(row).id===id);
 return matches.length===1?matches:[];
}
export async function studioAuthoritySnapshot(tx:Pick<Db,'studioRegistry'>,legacy:unknown){
 const rows=legacyStudioRows(legacy),ids=rows.flatMap(row=>{const value=asStudioObject(row).id;return fromStudioApplication(value)?[value as string]:[]});
 const active=ids.length?await tx.studioRegistry.findMany({where:{studioId:{in:ids},active:true},select:{studioId:true,payload:true,legacySnapshot:true}}):[];
 const byId=new Map(active.map(row=>[row.studioId,row]));
 return {active:byId,effective:rows.map(row=>byId.get(asStudioObject(row).id as string)?.payload??row)};
}
export async function effectiveStudioRows(tx:Pick<Db,'studioRegistry'>,legacy:unknown){return (await studioAuthoritySnapshot(tx,legacy)).effective;}
export async function ownedStudioRows(tx:Pick<Db,'studioRegistry'|'siteSettings'>,ids:string[]){
 if(!ids.length)return [];
 const active=await tx.studioRegistry.findMany({where:{studioId:{in:ids},active:true},select:{studioId:true,payload:true,nativePosition:true}});
 const byId=new Map(active.map(row=>[row.studioId,row.payload]));
 if(active.length===ids.length)return ids.flatMap(id=>byId.has(id)?[byId.get(id)!]:[]);
 const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{partners:true}});
 const owned=new Set(ids),seen=new Set<string>();
 const legacy=legacyStudioRows(settings?.partners).flatMap(row=>{
  const id=asStudioObject(row).id as string;
  if(!owned.has(id))return [];
  seen.add(id);
  return [byId.get(id)??row];
 });
 // A mixed cabinet keeps its original legacy order and includes native
 // admissions without a slot. Never append a missing migrated legacy row.
 const native=new Set(active.filter(row=>typeof row.nativePosition==='number'&&row.nativePosition<0).map(row=>row.studioId));
 return [...legacy,...ids.flatMap(id=>native.has(id)&&!seen.has(id)?[byId.get(id)!]:[])];
}

/** A public discussion write and an owner publication change lock the same
 * authoritative row. Source lock precedes registry row lock. */
export async function lockStudioForPublicWrite(tx:Db,id:string){
 await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR SHARE`;
 const active=await tx.$queryRaw<{payload:Prisma.JsonValue}[]>`SELECT payload FROM "StudioRegistry" WHERE "studioId"=${id} AND active FOR SHARE`;
 if(active.length)return [active[0].payload];
 const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{partners:true}});
 const matches=legacyStudioRows(settings?.partners).filter(row=>asStudioObject(row).id===id);
 return matches.length===1?matches:[];
}

type WriteSource={row:Record<string,unknown>;navigation:Prisma.JsonValue|undefined;save:(next:Record<string,unknown>)=>Promise<Prisma.JsonValue>};
async function lockActive(tx:Db,id:string):Promise<WriteSource>{
 const [locked]=await tx.$queryRaw<{payload:Prisma.JsonValue}[]>`SELECT payload FROM "StudioRegistry" WHERE "studioId"=${id} AND active FOR UPDATE`;
 if(!locked)throw new ConflictException('Кабинет изменился. Откройте свежую версию.');
 const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{navigation:true}});
 return {row:asStudioObject(locked.payload),navigation:settings?.navigation,save:async next=>(await tx.studioRegistry.update({where:{studioId:id},data:{payload:next as Prisma.InputJsonObject},select:{payload:true}})).payload};
}
/** Active studios share only a read lock on feature settings; each owns its
 * write lock. Legacy rows still use the original global lock and a source row
 * lock so the cutover cannot occur underneath an old write. */
export async function lockStudioSource(tx:Db,id:string):Promise<WriteSource>{
 if(await activeRow(tx,id)!==undefined){
  await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR SHARE`;
  return lockActive(tx,id);
 }
 await lockSiteSettings(tx);
 await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR UPDATE`;
 if(await activeRow(tx,id)!==undefined)return lockActive(tx,id);
 const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{partners:true,navigation:true}});
 const rows=legacyStudioRows(settings?.partners),index=rows.findIndex(row=>asStudioObject(row).id===id);
 if(index<0)throw unavailable();
 if(rows.filter(row=>asStudioObject(row).id===id).length!==1)throw new ConflictException('Студия имеет неоднозначный идентификатор. Обратитесь в редакцию.');
 return {row:asStudioObject(rows[index]),navigation:settings?.navigation,save:async next=>{
  const result=await tx.siteSettings.update({where:{id:'default'},data:{partners:rows.map((entry,i)=>i===index?next:entry) as Prisma.InputJsonArray},select:{partners:true}});
  return legacyStudioRows(result.partners)[index];
 }};
}
