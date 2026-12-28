import {studioHasPublicOwner} from './studio-public-owner';
import {randomUUID} from 'node:crypto';
import {BadRequestException,ConflictException,NotFoundException} from '@nestjs/common';
import {Prisma} from '../generated/prisma/client';
import {readStudioWorks} from './studio-profile';
import {publicPartner} from './studio-placement';
import {featureControlsFromNavigation,featureEnabled} from './feature-controls';

type Tx=Prisma.TransactionClient;
export type Membership='LISTED'|'ARCHIVED';
export type CanonicalWork={
 id:string;legacyAlias:string|null;membership:Membership;position:string;revision:string;
 payload:Prisma.JsonValue;firstPublishedAt:Date|null;portfolioRevision?:string;
};
type WorkRow={
 id:string;legacyAlias:string|null;membership:Membership;position:bigint;revision:string;
 payload:Prisma.JsonValue;firstPublishedAt:Date|null;
};
type State={revision:string;listedCount:number;archivedCount:number};
type SwapResult={revision:string;items:CanonicalWork[]};
export type CanonicalMutationResult={kind:'work';work:CanonicalWork}|({kind:'swap'}&SwapResult);
const uuid=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const fingerprintPattern=/^[a-f0-9]{64}$/;
const studioPattern=/^studio-[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const aliasPattern=/^project-[1-8]$/;
const stale=()=>new ConflictException('Портфолио изменилось. Обновите список работ.');
const missing=()=>new NotFoundException('Работа студии недоступна.');
const invalid=()=>new BadRequestException('Некорректная работа или операция портфолио.');
const positionLimit=9223372036854775807n;
const rowSql=Prisma.sql`w."workId"::text AS id,w."legacyAlias",w.membership,w."position",w.revision,w.payload,w."firstPublishedAt"`;
// Page never returns manuscripts/unknown fields. Invalid oversized historic
// metadata stays unreadable rather than being truncated into publishable data.
const pageSql=Prisma.sql`w."workId"::text AS id,w."legacyAlias",w.membership,w."position",w.revision,
 CASE WHEN octet_length(coalesce(w.payload->>'title',''))<=400 AND octet_length(coalesce(w.payload->>'description',''))<=16000
  AND octet_length(coalesce(w.payload->>'url',''))<=2000 AND octet_length(coalesce((w.payload->'photos')::text,''))<=8192 THEN
  coalesce((SELECT jsonb_object_agg(key,value) FROM jsonb_each(w.payload) WHERE key IN ('id','legacyKey','title','description','url')),'{}'::jsonb)
   || CASE WHEN w.payload?'photos' THEN jsonb_build_object('photos',CASE WHEN jsonb_typeof(w.payload->'photos')='array'
    THEN (SELECT coalesce(jsonb_agg(CASE WHEN jsonb_typeof(p)='object' THEN
        coalesce((SELECT jsonb_object_agg(key,value) FROM jsonb_each(p) WHERE key IN ('id','caption')),'{}'::jsonb)
        ELSE p END ORDER BY ord),'[]'::jsonb)
      FROM jsonb_array_elements(w.payload->'photos') WITH ORDINALITY AS photo(p,ord)) ELSE w.payload->'photos' END)
    ELSE '{}'::jsonb END
  ELSE NULL::jsonb END AS payload,w."firstPublishedAt"`;
function canonical(row:WorkRow,portfolioRevision?:string):CanonicalWork{
 return {id:row.id,legacyAlias:row.legacyAlias,membership:row.membership,position:row.position.toString(),revision:row.revision,payload:row.payload,firstPublishedAt:row.firstPublishedAt,...(portfolioRevision?{portfolioRevision}:{})};
}
function assertStudio(id:string){if(!studioPattern.test(id))throw missing();}
function assertKey(id:string){if(!uuid.test(id))throw invalid();}
function assertFingerprint(value:string){if(!fingerprintPattern.test(value))throw invalid();}
function assertMembership(value:Membership){if(value!=='LISTED'&&value!=='ARCHIVED')throw invalid();}
function writable(){if(process.env.USD_VENUE_LAN_MODE==='true')throw missing();}
function object(value:unknown):Record<string,unknown>{return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};}
function expected(state:State|null,value:string){if(!state)throw missing();if(state.revision!==value)throw stale();return state;}
async function state(tx:Tx,studioId:string,lock=false):Promise<State|null>{
 assertStudio(studioId);
 const rows=await tx.$queryRaw<State[]>`SELECT a.revision,a."listedCount",a."archivedCount"
 FROM "StudioPortfolioAuthority" a WHERE a."studioId"=${studioId} AND a.active ${lock?Prisma.sql`FOR UPDATE`:Prisma.empty}`;
 return rows[0]??null;
}
export async function canonicalPortfolioState(tx:Tx,studioId:string):Promise<{revision:string}|null>{
 const row=await state(tx,studioId);return row?{revision:row.revision}:null;
}
export const lookupCanonicalPortfolio=canonicalPortfolioState;
export async function canonicalPortfolioStates(tx:Tx,studioIds:string[]):Promise<Map<string,{revision:string}>>{
 if(studioIds.length>200||studioIds.some(id=>!studioPattern.test(id)))throw invalid();
 if(!studioIds.length)return new Map();
 const rows=await tx.$queryRaw<{studioId:string;revision:string}[]>`SELECT "studioId",revision FROM "StudioPortfolioAuthority"
 WHERE active AND "studioId" IN (${Prisma.join(studioIds)})`;
 return new Map(rows.map(r=>[r.studioId,{revision:r.revision}]));
}
/** Call after the established source lock: feature/source -> registry -> gallery -> canonical portfolio -> app. */
export async function lockCanonicalPortfolio(tx:Tx,studioId:string):Promise<{revision:string}|null>{
 if(!await state(tx,studioId))return null;
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-studio-gallery:'+studioId}))`;
 const row=await state(tx,studioId,true);if(!row)throw stale();
 return {revision:row.revision};
}
async function rawWork(tx:Tx,studioId:string,routeKey:string):Promise<WorkRow|null>{
 assertStudio(studioId);
 const lower=routeKey.toLowerCase();
 const match=uuid.test(lower)?Prisma.sql`w."workId"=${lower}::uuid`:aliasPattern.test(routeKey)?Prisma.sql`w."legacyAlias"=${routeKey}`:null;
 if(!match)return null;
 const rows=await tx.$queryRaw<WorkRow[]>`SELECT ${rowSql} FROM "StudioPortfolioWork" w
 JOIN "StudioPortfolioAuthority" a ON a."studioId"=w."studioId" AND a.active WHERE w."studioId"=${studioId} AND ${match} LIMIT 2`;
 return rows.length===1?rows[0]:null;
}
/** Includes archived; caller must enforce LISTED for public reads and exact owner for archived. */
export async function readCanonicalWork(tx:Tx,studioId:string,routeKey:string):Promise<CanonicalWork|null>{
 const row=await rawWork(tx,studioId,routeKey);return row?canonical(row):null;
}
export const getCanonicalWork=readCanonicalWork;
type Cursor=[string,Membership,string,string,string];
const encode=(c:Cursor)=>Buffer.from(JSON.stringify(c)).toString('base64url');
function decode(raw:string,studioId:string,member:Membership,revision:string):{position:bigint;id:string}{
 if(raw.length>512||!/^[A-Za-z0-9_-]+$/.test(raw))throw invalid();
 try{
  const parsed=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'));
  if(!Array.isArray(parsed)||parsed.length!==5||encode(parsed as Cursor)!==raw||parsed[0]!==studioId||parsed[1]!==member||
    typeof parsed[2]!=='string'||!uuid.test(parsed[2])||typeof parsed[3]!=='string'||!/^\d{1,19}$/.test(parsed[3])||typeof parsed[4]!=='string'||!uuid.test(parsed[4]))throw invalid();
  if(parsed[2]!==revision)throw stale();
  const pos=BigInt(parsed[3]);if(pos<0n||pos>positionLimit)throw invalid();
  return {position:pos,id:parsed[4]};
 }catch(e){if(e instanceof ConflictException||e instanceof BadRequestException)throw e;throw invalid();}
}
/** Bounded keyset, exact revision scoped cursor, constant-time count maintained
 * by DB trigger. Use RepeatableRead for public authority+metadata snapshots. */
export async function readCanonicalPortfolioPage(tx:Tx,studioId:string,membership:Membership,after?:string|null,limit=24):Promise<{items:CanonicalWork[];nextCursor:string|null;total:number}>{
 assertMembership(membership);if(!Number.isInteger(limit)||limit<1||limit>24)throw invalid();
 const s=await state(tx,studioId);if(!s)throw missing();
 const cursor=after==null?null:decode(after,studioId,membership,s.revision);
 if(cursor){
  const found=await tx.$queryRaw<{present:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "StudioPortfolioWork" WHERE "studioId"=${studioId}
   AND membership=${membership} AND "position"=${cursor.position} AND "workId"=${cursor.id}::uuid) AS present`;
  if(!found[0]?.present)throw stale();
 }
 const rows=await tx.$queryRaw<WorkRow[]>`SELECT ${pageSql} FROM "StudioPortfolioWork" w
 JOIN "StudioPortfolioAuthority" a ON a."studioId"=w."studioId" AND a.active AND a.revision=${s.revision}
 WHERE w."studioId"=${studioId} AND w.membership=${membership}
 ${cursor?Prisma.sql`AND w."position">${cursor.position}`:Prisma.empty}
 ORDER BY w."position" LIMIT ${limit+1}`;
 if((await state(tx,studioId))?.revision!==s.revision)throw stale();
 const selected=rows.slice(0,limit),last=selected.at(-1);
 return {items:selected.map(r=>canonical(r,s.revision)),nextCursor:last&&rows.length>limit?encode([studioId,membership,s.revision,last.position.toString(),last.id]):null,
  total:membership==='LISTED'?s.listedCount:s.archivedCount};
}
export async function readCanonicalAsset(tx:Tx,studioId:string,assetId:string):Promise<{id:string;contentType:string}|null>{
 assertStudio(studioId);if(!uuid.test(assetId))return null;
 const rows=await tx.$queryRaw<{id:string;contentType:string}[]>`SELECT a."assetId"::text AS id,a."contentType"
 FROM "StudioPortfolioAsset" a JOIN "StudioPortfolioAuthority" p ON p."studioId"=a."studioId" AND p.active
 WHERE a."studioId"=${studioId} AND a."assetId"=${assetId}::uuid`;
 return rows[0]??null;
}
export async function canonicalAssetIds(tx:Tx,studioId:string,ids:string[]):Promise<string[]>{
 assertStudio(studioId);
 if(ids.length>40||ids.some(id=>!uuid.test(id)))throw invalid();
 if(!ids.length)return [];
 const rows=await tx.$queryRaw<{id:string}[]>`SELECT a."assetId"::text AS id FROM "StudioPortfolioAsset" a
 JOIN "StudioPortfolioAuthority" p ON p."studioId"=a."studioId" AND p.active
 WHERE a."studioId"=${studioId} AND a."assetId" IN (${Prisma.join(ids.map(id=>Prisma.sql`${id}::uuid`))})`;
 return rows.map(r=>r.id);
}
export const listCanonicalAssetIds=canonicalAssetIds;
export async function insertCanonicalAsset(tx:Tx,studioId:string,assetId:string,contentType:string){
 writable();assertKey(assetId);if(!['image/jpeg','image/png','image/webp'].includes(contentType))throw invalid();
 if(!await state(tx,studioId,true))throw missing();
 await tx.$executeRaw`INSERT INTO "StudioPortfolioAsset"("studioId","assetId","contentType") VALUES(${studioId},${assetId}::uuid,${contentType})`;
}
export async function readCanonicalListedWorkByAsset(tx:Tx,studioId:string,assetId:string):Promise<CanonicalWork|null>{
 assertStudio(studioId);if(!uuid.test(assetId))return null;
 const rows=await tx.$queryRaw<WorkRow[]>`SELECT ${rowSql} FROM "StudioPortfolioWorkPhoto" p
 JOIN "StudioPortfolioWork" w ON w."studioId"=p."studioId" AND w."workId"=p."workId" AND w.membership='LISTED'
 JOIN "StudioPortfolioAuthority" a ON a."studioId"=w."studioId" AND a.active
 WHERE p."studioId"=${studioId} AND p."assetId"=${assetId}::uuid AND p.membership='LISTED' LIMIT 2`;
 return rows.length===1?canonical(rows[0]):null;
}
export async function isCanonicalAssetListed(tx:Tx,studioId:string,assetId:string){return !!await readCanonicalListedWorkByAsset(tx,studioId,assetId);}
function serializeWork(work:CanonicalWork){return {...work,firstPublishedAt:work.firstPublishedAt?.toISOString()??null};}
function parseWork(value:unknown):CanonicalWork{
 const p=object(value);
 if(typeof p.id!=='string'||!uuid.test(p.id)||typeof p.revision!=='string'||!uuid.test(p.revision)||
  typeof p.position!=='string'||!/^\d{1,19}$/.test(p.position)||!(p.membership==='LISTED'||p.membership==='ARCHIVED')||
  !(p.legacyAlias===null||typeof p.legacyAlias==='string'&&aliasPattern.test(p.legacyAlias))||
  typeof p.portfolioRevision!=='string'||!uuid.test(p.portfolioRevision)||p.payload===undefined||
  !(p.firstPublishedAt===null||typeof p.firstPublishedAt==='string'&&Number.isFinite(Date.parse(p.firstPublishedAt))))throw stale();
 return {...p,firstPublishedAt:p.firstPublishedAt===null?null:new Date(p.firstPublishedAt as string)} as CanonicalWork;
}
/** Exact replay must be queried after current owner authorization and before
 * inspecting mutable work content. Fingerprint is bound by caller to request
 * kind/route/body/expected revisions, not derived from current record. */
export async function readCanonicalMutation(tx:Tx,studioId:string,requestKey:string,requestFingerprint:string):Promise<CanonicalMutationResult|null>{
 assertStudio(studioId);assertKey(requestKey);assertFingerprint(requestFingerprint);
 const rows=await tx.$queryRaw<{fingerprint:string;receipt:Prisma.JsonValue}[]>`SELECT o.fingerprint,o.receipt FROM "StudioPortfolioOperation" o
 JOIN "StudioPortfolioAuthority" a ON a."studioId"=o."studioId" AND a.active WHERE o."studioId"=${studioId} AND o."requestKey"=${requestKey}::uuid`;
 const row=rows[0];if(!row)return null;
 if(row.fingerprint!==requestFingerprint)throw new ConflictException('Этот ключ уже относится к другой операции.');
 const receipt=object(row.receipt);
 if(receipt.kind==='work')return {kind:'work',work:parseWork(receipt.work)};
 if(receipt.kind==='swap'&&typeof receipt.revision==='string'&&uuid.test(receipt.revision)&&Array.isArray(receipt.items)&&receipt.items.length===2)
  return {kind:'swap',revision:receipt.revision,items:receipt.items.map(parseWork)};
 throw stale();
}
async function saveReceipt(tx:Tx,studioId:string,requestKey:string,fingerprint:string,result:CanonicalMutationResult){
 const receipt=result.kind==='work'?{kind:'work',work:serializeWork(result.work)}:{kind:'swap',revision:result.revision,items:result.items.map(serializeWork)};
 await tx.$executeRaw`INSERT INTO "StudioPortfolioOperation"("studioId","requestKey",fingerprint,receipt)
 VALUES(${studioId},${requestKey}::uuid,${fingerprint},${JSON.stringify(receipt)}::jsonb)`;
}
async function nextPosition(tx:Tx,id:string,member:Membership){
 const rows=await tx.$queryRaw<{position:bigint}[]>`SELECT "position" FROM "StudioPortfolioWork" WHERE "studioId"=${id}
 AND membership=${member} ORDER BY "position" DESC LIMIT 1`;
 const n=rows.length?rows[0].position+1n:0n;if(n>positionLimit)throw stale();return n;
}
function validatePayload(value:Prisma.InputJsonValue|Prisma.JsonValue|undefined,id:string,alias:string|null,requireArticle:boolean){
 const row=object(value);
 if((typeof row.id!=='string'||row.id.toLowerCase()!==id)||(alias===null?Object.hasOwn(row,'legacyKey'):row.legacyKey!==alias))throw invalid();
 const json=JSON.stringify(row);if(Buffer.byteLength(json)>512*1024)throw invalid();
 const parsed=readStudioWorks([row])?.[0];
 if(!parsed||parsed.id!==id||requireArticle&&(!parsed.articleFormat||!parsed.articleBlocks?.length))throw invalid();
 const ids=(parsed.photos??[]).map(p=>p.id);
 if(parsed.url&&Buffer.byteLength(parsed.url)>2048)throw invalid();
 return {json,ids,urlKey:parsed.url??null};
}
async function verifyOwnership(tx:Tx,studioId:string,workId:string,ids:string[]){
 const owned=await canonicalAssetIds(tx,studioId,ids);
 if(owned.length!==ids.length)throw new BadRequestException('Используйте только фотографии этой студии.');
 if(!ids.length)return;
 const [conflict]=await tx.$queryRaw<{present:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "StudioPortfolioWorkPhoto" WHERE "studioId"=${studioId}
  AND membership='LISTED' AND "workId"<>${workId}::uuid AND "assetId" IN (${Prisma.join(ids.map(id=>Prisma.sql`${id}::uuid`))})) AS present`;
 if(conflict?.present)throw new ConflictException('Фотография уже используется в опубликованной работе.');
}
async function verifyUrl(tx:Tx,studioId:string,workId:string,urlKey:string|null){
 if(urlKey===null)return;
 const [conflict]=await tx.$queryRaw<{present:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "StudioPortfolioWork" WHERE "studioId"=${studioId}
 AND membership='LISTED' AND "workId"<>${workId}::uuid AND "urlKey"=${urlKey}) AS present`;
 if(conflict?.present)throw new ConflictException('Эта ссылка уже используется в опубликованной работе.');
}
async function replacePhotos(tx:Tx,studioId:string,workId:string,member:Membership,ids:string[]){
 await tx.$executeRaw`DELETE FROM "StudioPortfolioWorkPhoto" WHERE "studioId"=${studioId} AND "workId"=${workId}::uuid`;
 if(ids.length)await tx.$executeRaw`INSERT INTO "StudioPortfolioWorkPhoto"("studioId","workId","assetId",membership)
 VALUES ${Prisma.join(ids.map(id=>Prisma.sql`(${studioId},${workId}::uuid,${id}::uuid,${member})`))}`;
}
async function genuinePublication(tx:Tx,id:string):Promise<Date|null>{
 const [row]=await tx.$queryRaw<{payload:Prisma.JsonValue;navigation:Prisma.JsonValue}[]>`SELECT r.payload,s.navigation
 FROM "StudioRegistry" r JOIN "SiteSettings" s ON s.id='default' WHERE r."studioId"=${id} AND r.active`;
 if(!row||!featureEnabled('usdPro',featureControlsFromNavigation(row.navigation))||!publicPartner(object(row.payload),true)||!await studioHasPublicOwner(tx,id))return null;
 return new Date();
}
export type WorkMutation={kind:'create'|'edit'|'withdraw'|'restore';id:string;expectedRevision:string;expectedWorkRevision?:string;requestKey:string;requestFingerprint:string;payload?:Prisma.InputJsonValue};
/** Single-row canonical authoring. No aggregate array/total work count cap.
 * Input must already be normalized by the dedicated editor; repository also
 * enforces raw shape, identity, ownership, CAS and durable exact idempotency. */
export async function mutateCanonicalWork(tx:Tx,studioId:string,input:WorkMutation):Promise<CanonicalWork>{
 writable();assertKey(input.id);assertKey(input.expectedRevision);assertKey(input.requestKey);assertFingerprint(input.requestFingerprint);
 if(!['create','edit','withdraw','restore'].includes(input.kind))throw invalid();
 if(input.kind==='create'?input.expectedWorkRevision!==undefined:!input.expectedWorkRevision||!uuid.test(input.expectedWorkRevision))throw invalid();
 if((input.kind==='create'||input.kind==='edit')!==(input.payload!==undefined))throw invalid();
 const s=await state(tx,studioId,true);if(!s)throw missing();
 const retry=await readCanonicalMutation(tx,studioId,input.requestKey,input.requestFingerprint);
 if(retry){if(retry.kind!=='work')throw stale();return retry.work;}
 expected(s,input.expectedRevision);
 const previous=await rawWork(tx,studioId,input.id);
 if(input.kind==='create'){
  if(previous)throw new ConflictException('Работа уже существует.');
  const data=validatePayload(input.payload,input.id,null,true);
  await verifyOwnership(tx,studioId,input.id,data.ids);await verifyUrl(tx,studioId,input.id,data.urlKey);
  const pos=await nextPosition(tx,studioId,'LISTED'),published=await genuinePublication(tx,studioId);
  await tx.$executeRaw`INSERT INTO "StudioPortfolioWork"("studioId","workId",membership,"position",revision,payload,"urlKey","firstPublishedAt")
   VALUES(${studioId},${input.id}::uuid,'LISTED',${pos},${randomUUID()},${data.json}::jsonb,${data.urlKey},${published}::timestamptz)`;
  await replacePhotos(tx,studioId,input.id,'LISTED',data.ids);
 }else{
  if(!previous)throw missing();
  if(previous.revision!==input.expectedWorkRevision)throw stale();
  if(input.kind==='edit'){
   if(previous.membership!=='LISTED')throw missing();
   const data=validatePayload(input.payload,input.id,previous.legacyAlias,true);
   await verifyOwnership(tx,studioId,input.id,data.ids);await verifyUrl(tx,studioId,input.id,data.urlKey);
   await tx.$executeRaw`UPDATE "StudioPortfolioWork" SET payload=${data.json}::jsonb,"urlKey"=${data.urlKey},revision=${randomUUID()} WHERE "studioId"=${studioId} AND "workId"=${input.id}::uuid`;
   await replacePhotos(tx,studioId,input.id,'LISTED',data.ids);
  }else{
   const member:Membership=input.kind==='withdraw'?'ARCHIVED':'LISTED';
   if(previous.membership===member)throw stale();
   // Existing readable historic photo/link works can withdraw and restore
   // symmetrically; only new/edit documents must satisfy the rich writer.
   const data=validatePayload(previous.payload,input.id,previous.legacyAlias,false);
   if(member==='LISTED'){await verifyOwnership(tx,studioId,input.id,data.ids);await verifyUrl(tx,studioId,input.id,data.urlKey);}
   const pos=await nextPosition(tx,studioId,member);
   await tx.$executeRaw`UPDATE "StudioPortfolioWork" SET membership=${member},"position"=${pos},revision=${randomUUID()}
    WHERE "studioId"=${studioId} AND "workId"=${input.id}::uuid`;
  }
 }
 const final=await rawWork(tx,studioId,input.id),next=await state(tx,studioId);if(!final||!next)throw stale();
 const work=canonical(final,next.revision);
 await saveReceipt(tx,studioId,input.requestKey,input.requestFingerprint,{kind:'work',work});
 return work;
}
export type WorkSwap={workId:string;otherId:string;expectedRevision:string;requestKey:string;requestFingerprint:string};
export async function swapCanonicalWorks(tx:Tx,studioId:string,input:WorkSwap):Promise<SwapResult>{
 writable();assertKey(input.workId);assertKey(input.otherId);assertKey(input.expectedRevision);assertKey(input.requestKey);assertFingerprint(input.requestFingerprint);
 if(input.workId===input.otherId)throw invalid();
 const s=await state(tx,studioId,true);if(!s)throw missing();
 const retry=await readCanonicalMutation(tx,studioId,input.requestKey,input.requestFingerprint);
 if(retry){if(retry.kind!=='swap')throw stale();return {revision:retry.revision,items:retry.items};}
 expected(s,input.expectedRevision);
 const one=await rawWork(tx,studioId,input.workId),two=await rawWork(tx,studioId,input.otherId);
 if(!one||!two||one.membership!=='LISTED'||two.membership!=='LISTED')throw missing();
 const a=one.position<two.position?one:two,b=one.position<two.position?two:one;
 // Only neighbouring rows: indexed range check, no unbounded reorder.
 const [between]=await tx.$queryRaw<{present:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "StudioPortfolioWork" WHERE "studioId"=${studioId}
 AND membership='LISTED' AND "position">${a.position} AND "position"<${b.position}) AS present`;
 if(between?.present)throw stale();
 await tx.$executeRaw`SET CONSTRAINTS "StudioPortfolioWork_studioId_membership_position_key" DEFERRED`;
 await tx.$executeRaw`UPDATE "StudioPortfolioWork" SET "position"=CASE WHEN "workId"=${one.id}::uuid THEN ${two.position}::bigint ELSE ${one.position}::bigint END,revision=gen_random_uuid()::text
 WHERE "studioId"=${studioId} AND "workId" IN (${one.id}::uuid,${two.id}::uuid)`;
 await tx.$executeRaw`SET CONSTRAINTS "StudioPortfolioWork_studioId_membership_position_key" IMMEDIATE`;
 const next=await state(tx,studioId),first=await rawWork(tx,studioId,input.workId),second=await rawWork(tx,studioId,input.otherId);
 if(!next||!first||!second)throw stale();
 const result={revision:next.revision,items:[first,second].sort((x,y)=>x.position<y.position?-1:1).map(r=>canonical(r,next.revision))};
 await saveReceipt(tx,studioId,input.requestKey,input.requestFingerprint,{kind:'swap',...result});
 return result;
}
