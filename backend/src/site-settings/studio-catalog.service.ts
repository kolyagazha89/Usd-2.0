import {BadRequestException,Injectable} from '@nestjs/common';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {siteFeatureEnabled} from './feature-controls';
import {publicPartner,publicPartnerCard} from './studio-placement';
import {rewriteLegacyPublicMediaUrls} from './legacy-media-url';
import {asStudioObject} from './studio-photo-registry';

type Db=Prisma.TransactionClient;
const pageSize=24,cityPageSize=100,legacyBatchSize=128;
const certified=Prisma.sql`entry."publicCertified" AND entry."verifiedOn"<=to_char((now() AT TIME ZONE 'UTC')::date,'YYYY-MM-DD')`;
const uniqueCandidate=Prisma.sql`entry."directoryCandidate"=true AND entry."unambiguous"=true AND NOT EXISTS (
 SELECT 1 FROM "StudioCatalogueReadSource" duplicate WHERE duplicate."studioId"=entry."studioId"
  AND duplicate."sourcePosition"<>entry."sourcePosition")`;
function text(value:unknown,max:number){
 if(value===undefined)return '';
 if(typeof value!=='string'||value.length>max||/[\u0000-\u001f\u007f]/.test(value))throw new BadRequestException('Некорректный фильтр студий.');
 return value.trim();
}
function page(value?:string,size=pageSize){
 if(value===undefined)return 0;
 if(typeof value!=='string'||!/^(0|[1-9]\d*)$/.test(value)||!Number.isSafeInteger((Number(value)+1)*size))
  throw new BadRequestException('Некорректная страница каталога.');
 return Number(value);
}
function validStudioId(id:unknown):id is string{
 return typeof id==='string'&&id.length<=160&&Boolean(id.trim())&&id!=='.'&&id!=='..'&&!/[\u0000-\u001f\u007f]/.test(id);
}
function studio(row:unknown){
 const raw=asStudioObject(row),placement=publicPartner(raw,true);
 return validStudioId(raw.id)&&placement?.studioProfile?placement.studioProfile:null;
}
function card(row:unknown){
 const raw=asStudioObject(row),projected=publicPartnerCard(raw,true);
 if(!validStudioId(raw.id)||!projected?.studioProfile)return null;
 const {name,description,...rest}=projected as typeof projected&{name?:unknown;description?:unknown};
 return rewriteLegacyPublicMediaUrls({...rest,isActive:true,isPublished:true,name:typeof name==='string'&&name.trim()?name:'Студия автозвука',
  ...(typeof description==='string'?{description}:{})},process.env.API_PUBLIC_URL??'https://api.usd-russia.ru');
}

/** A search result contains the studio's identity and at most one actual
 * published portfolio cover. Never send the full portfolio/manuscript list. */
function catalogueCard(row:unknown){
 const full=card(row);
 if(!full?.studioProfile)return null;
 const {works,...profile}=full.studioProfile,index=works?.findIndex(work=>work.photos?.[0])??-1,cover=index>=0?works?.[index]:undefined;
 return {...full,studioProfile:{...profile,...(cover?{works:[{id:cover.id??'project-'+(index+1),title:cover.title,photos:[cover.photos![0]]}]}:{})}};
}
function result<Rows>(enabled:boolean,position:number,size:number,total:number,items:Rows){
 const last=Math.max(0,Math.ceil(total/size)-1);
 return {protocol:1,enabled,page:position,pageSize:size,total,items,
  previousPage:position>0?Math.min(position-1,last):null,nextPage:position<last?position+1:null};
}
/** An exact, bounded legacy fallback. The migration certifies common valid
 * profiles in SQL, but does not guess whether unusual WHATWG/Unicode values
 * are safe. Validate only the uncertified candidates with the same sanitizer
 * as the old publisher, keeping only their positions, never all manuscripts. */
async function eligibility(tx:Db){
 const allowed:number[]=[];
 // Native positions descend below zero; legacy ordinality remains positive.
 let after=-2147483648;
 for(;;){
  const rows=await tx.$queryRaw<{sourcePosition:number;publicMeta:Prisma.JsonValue}[]>(Prisma.sql`
   SELECT entry."sourcePosition",entry."publicMeta" FROM "StudioCatalogueReadSource" entry
   WHERE ${uniqueCandidate} AND NOT (${certified}) AND entry."sourcePosition">${after}
   ORDER BY entry."sourcePosition" LIMIT ${legacyBatchSize}`);
  for(const row of rows){if(studio(row.publicMeta))allowed.push(row.sourcePosition);after=row.sourcePosition;}
  if(rows.length<legacyBatchSize)break;
 }
 return Prisma.sql`${uniqueCandidate} AND ((${certified}) OR entry."sourcePosition" IN (
  SELECT value::integer FROM jsonb_array_elements_text(${JSON.stringify(allowed)}::jsonb)))`;
}
async function cityPage(tx:Db,eligible:Prisma.Sql,position:number,search:string){
 const where=Prisma.sql`${eligible} AND position(usd_studio_search_key(${search}) IN entry."cityKey")>0`;
 const [count]=await tx.$queryRaw<{total:bigint}[]>(Prisma.sql`SELECT count(DISTINCT entry."cityKey") AS total FROM "StudioCatalogueReadSource" entry WHERE ${where}`);
 const rows=await tx.$queryRaw<{name:string}[]>(Prisma.sql`
  SELECT min(entry."displayCity" COLLATE "C") AS name FROM "StudioCatalogueReadSource" entry WHERE ${where}
  GROUP BY entry."cityKey" ORDER BY entry."cityKey" COLLATE "C" LIMIT ${cityPageSize} OFFSET ${position*cityPageSize}`);
 return result(true,position,cityPageSize,Number(count.total),rows.map(row=>row.name));
}

@Injectable()
export class StudioCatalogService {
 constructor(private readonly db:PrismaService){}
 async list(query:{page?:string;city?:string;q?:string}={}){
  const position=page(query.page),city=text(query.city,80),search=text(query.q,100);
  return this.db.$transaction(async tx=>{
   if(!await siteFeatureEnabled(tx,'usdPro'))return {...result(false,position,pageSize,0,[]),cities:[],citiesTotal:0,nextCityPage:null};
   const eligible=await eligibility(tx);
   const where=Prisma.sql`${eligible} AND (usd_studio_search_key(${city})='' OR entry."cityKey"=usd_studio_search_key(${city}))
    AND EXISTS (SELECT 1 FROM unnest(entry."searchKeys") term WHERE position(usd_studio_search_key(${search}) IN term)>0)`;
   const [count]=await tx.$queryRaw<{total:bigint}[]>(Prisma.sql`SELECT count(*) AS total FROM "StudioCatalogueReadSource" entry WHERE ${where}`);
   const rows=await tx.$queryRaw<{payload:Prisma.JsonValue}[]>(Prisma.sql`
    SELECT entry.payload FROM "StudioCatalogueReadSource" entry WHERE ${where}
    ORDER BY entry."sortOrder",entry."nameKey" COLLATE "C",entry."studioId" COLLATE "C",entry."sourcePosition"
    LIMIT ${pageSize} OFFSET ${position*pageSize}`);
   // Run the existing public allowlist again on every returned full row.
   // An unexpected certificate mismatch fails closed, not a stale fallback.
   const items=rows.map(row=>catalogueCard(row.payload));
   if(items.some(item=>!item))throw new Error('Studio catalogue projection mismatch');
   const cities=await cityPage(tx,eligible,0,'');
   return {...result(true,position,pageSize,Number(count.total),items),cities:cities.items,citiesTotal:cities.total,nextCityPage:cities.nextPage};
  },{isolationLevel:'RepeatableRead'});
 }
 async cities(query:{page?:string;q?:string}={}){
  const position=page(query.page,cityPageSize),search=text(query.q,80);
  return this.db.$transaction(async tx=>{
   if(!await siteFeatureEnabled(tx,'usdPro'))return result(false,position,cityPageSize,0,[]);
   return cityPage(tx,await eligibility(tx),position,search);
  },{isolationLevel:'RepeatableRead'});
 }
 async detail(id:string,workId?:string){
  if(!validStudioId(id))throw new BadRequestException('Некорректная студия.');
  if(workId!==undefined&&!/^[a-z0-9_-]{1,128}$/i.test(workId))throw new BadRequestException('Некорректная работа студии.');
  return this.db.$transaction(async tx=>{
   const enabled=await siteFeatureEnabled(tx,'usdPro');
   if(!enabled)return {protocol:1,enabled,item:null};
   const rows=await tx.$queryRaw<{payload:Prisma.JsonValue;unambiguous:boolean}[]>`SELECT payload,"unambiguous" FROM "StudioCatalogueReadSource" WHERE "studioId"=${id} LIMIT 2`;
   const current=rows.length===1&&rows[0].unambiguous?card(rows[0].payload):null;
   if(workId===undefined||!current?.studioProfile)return {protocol:1,enabled,item:current};
   const {works,...profile}=current.studioProfile;
   const found=works?.filter((work,index)=>(work.id??'project-'+(index+1))===workId);
   // The scoped item echoes a legacy route alias, not a new stored ID. No
   // unrelated work documents or duplicate aliases leave this endpoint.
   const item=found?.length===1?{...current,studioProfile:{...profile,works:[{...found[0],id:workId}]}}:null;
   return {protocol:1,enabled,item};
  },{isolationLevel:'RepeatableRead'});
 }
}
