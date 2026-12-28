import {BadRequestException,Injectable} from '@nestjs/common';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {siteFeatureEnabled} from './feature-controls';
import {publicationVersion} from '../participants/publication-consent';
import {publicStudioOwnerWhere,studioHasPublicOwner,studioOwnerConsentVersion} from './studio-public-owner';
import {publicStudioOwner,studioOwnerSelect} from './studio-identities';
import {fromStudioApplication,publicPartner,publicPartnerCard} from './studio-placement';
import {rewriteLegacyPublicMediaUrls} from './legacy-media-url';
import {asStudioObject} from './studio-photo-registry';
import {canonicalListedWork,canonicalWorkSummary,studioMetadataOnly} from './studio-public-portfolio';
import {readCanonicalWork,type CanonicalWork} from './studio-portfolio-repository';

type Db=Prisma.TransactionClient;
const pageSize=24,cityPageSize=100,legacyBatchSize=128;
const portfolioCapability={protocol:1,pageSize};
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
 const owner=publicStudioOwnerWhere(Prisma.sql`entry."studioId"`,await studioOwnerConsentVersion(tx));
 let after=0;
 for(;;){
  const rows=await tx.$queryRaw<{sourcePosition:number;publicMeta:Prisma.JsonValue}[]>(Prisma.sql`
   SELECT entry."sourcePosition",entry."publicMeta" FROM "StudioCatalogueReadSource" entry
   WHERE ${uniqueCandidate} AND ${owner} AND NOT (${certified}) AND entry."sourcePosition">${after}
   ORDER BY entry."sourcePosition" LIMIT ${legacyBatchSize}`);
  for(const row of rows){if(studio(row.publicMeta))allowed.push(row.sourcePosition);after=row.sourcePosition;}
  if(rows.length<legacyBatchSize)break;
 }
 return Prisma.sql`${uniqueCandidate} AND ${owner} AND ((${certified}) OR entry."sourcePosition" IN (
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
   const rows=await tx.$queryRaw<{payload:Prisma.JsonValue;relational:boolean;id:string|null;legacyAlias:string|null;
    membership:CanonicalWork['membership']|null;position:string|null;revision:string|null;workPayload:Prisma.JsonValue;firstPublishedAt:Date|null}[]>(Prisma.sql`
    WITH picked AS (
      SELECT entry.* FROM "StudioCatalogueReadSource" entry WHERE ${where}
      ORDER BY entry."sortOrder",entry."nameKey" COLLATE "C",entry."studioId" COLLATE "C",entry."sourcePosition"
      LIMIT ${pageSize} OFFSET ${position*pageSize}
    )
    SELECT CASE WHEN authority.active THEN picked.payload #- '{studioProfile,works}' ELSE picked.payload END AS payload,coalesce(authority.active,false) AS relational,
     cover."workId"::text AS id,cover."legacyAlias",cover.membership,cover.position::text,cover.revision,
     (SELECT coalesce(jsonb_object_agg(e.key,e.value),'{}'::jsonb) FROM jsonb_each(cover.payload) e
      WHERE e.key IN ('id','legacyKey','title','description','url','photos')) AS "workPayload",cover."firstPublishedAt"
    FROM picked LEFT JOIN "StudioPortfolioAuthority" authority ON authority."studioId"=picked."studioId"
    LEFT JOIN LATERAL (
     SELECT w.* FROM "StudioPortfolioWork" w
      WHERE authority.active AND w."studioId"=picked."studioId" AND w.membership='LISTED'
      AND jsonb_typeof(w.payload->'photos')='array'
      AND w.payload->'photos'<>'[]'::jsonb
      ORDER BY w.position,w."workId" LIMIT 1
    ) cover ON true
    ORDER BY picked."sortOrder",picked."nameKey" COLLATE "C",picked."studioId" COLLATE "C",picked."sourcePosition"`);
   // Run the existing public allowlist again on every returned full row.
   // An unexpected certificate mismatch fails closed, not a stale fallback.
   const items=rows.map(row=>{
    if(!row.relational)return catalogueCard(row.payload);
    const profileCard=card(studioMetadataOnly(row.payload));
    if(!profileCard?.studioProfile)return null;
    const cover=row.id&&row.position&&row.revision&&row.membership?canonicalListedWork({
     id:row.id,legacyAlias:row.legacyAlias,membership:row.membership,position:row.position,revision:row.revision,
     payload:row.workPayload,firstPublishedAt:row.firstPublishedAt}):null;
    return {...profileCard,studioProfile:{...profileCard.studioProfile,
     ...(cover?.photos?.[0]?{works:[{id:cover.id,title:cover.title,photos:[cover.photos[0]]}]}:{})}};
   });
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
   if(!enabled||!await studioHasPublicOwner(tx,id))return {protocol:1,enabled,item:null};
   const rows=await tx.$queryRaw<{payload:Prisma.JsonValue;unambiguous:boolean;relational:boolean}[]>`
    SELECT CASE WHEN authority.active THEN source.payload #- '{studioProfile,works}' ELSE source.payload END AS payload,source."unambiguous",coalesce(authority.active,false) AS relational
    FROM "StudioCatalogueReadSource" source LEFT JOIN "StudioPortfolioAuthority" authority ON authority."studioId"=source."studioId"
    WHERE source."studioId"=${id} LIMIT 2`;
   const source=rows.length===1&&rows[0].unambiguous?rows[0]:null;
   const current=source?card(source.relational?studioMetadataOnly(source.payload):source.payload):null;
   if(source?.relational&&current?.studioProfile){
    if(workId===undefined)return {protocol:1,enabled,item:current,portfolio:portfolioCapability};
    const work=canonicalListedWork(await readCanonicalWork(tx,id,workId));
    // Public route remains the prior stable alias; the immutable UUID remains
    // usable for internal ownership/reaction lookup without adding a duplicate public route.
    const item=work?.id===workId?{...current,studioProfile:{...current.studioProfile,works:[work]}}:null;
    return {protocol:1,enabled,item,portfolio:portfolioCapability};
   }
   if(workId===undefined||!current?.studioProfile)return {protocol:1,enabled,item:current};
   const {works,...profile}=current.studioProfile;
   const found=works?.filter((work,index)=>(work.id??'project-'+(index+1))===workId);
   // The scoped item echoes a legacy route alias, not a new stored ID. No
   // unrelated work documents or duplicate aliases leave this endpoint.
   const item=found?.length===1?{...current,studioProfile:{...profile,works:[{...found[0],id:workId}]}}:null;
   return {protocol:1,enabled,item};
  },{isolationLevel:'RepeatableRead'});
 }
 /** A narrow detail-only read usable by both the compact and legacy directory.
   * Match the same authoritative publication source and server-generated ID as
   * the participant's reciprocal ownership badge. A caller cannot use this
   * endpoint to discover an owner behind a hidden, invalid or ambiguous card. */
 async owner(id:string){
  if(!validStudioId(id))throw new BadRequestException('Некорректная студия.');
  if(!fromStudioApplication(id)||id!==id.toLowerCase())return {owner:null};
  return this.db.$transaction(async tx=>{
   if(!await siteFeatureEnabled(tx,'usdPro'))return {owner:null};
   const rows=await tx.$queryRaw<{publicMeta:Prisma.JsonValue;unambiguous:boolean}[]>`
    SELECT source."publicMeta",source."unambiguous" FROM "StudioCatalogueReadSource" source
    WHERE source."studioId"=${id} LIMIT 2`;
   if(rows.length!==1||!rows[0].unambiguous||asStudioObject(rows[0].publicMeta).id!==id||!studio(rows[0].publicMeta))return {owner:null};
   const application=await tx.studioApplication.findFirst({where:{id:id.slice(7),state:'ACCEPTED',partnerId:id},select:{user:{select:studioOwnerSelect}}});
   const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{legal:true}});
   return {owner:publicStudioOwner(application?.user,publicationVersion(settings?.legal))};
  },{isolationLevel:'RepeatableRead'});
 }
 async portfolio(id:string,at?:string){
  if(!validStudioId(id))throw new BadRequestException('Некорректная студия.');
  const position=page(at);
  return this.db.$transaction(async tx=>{
   if(!await siteFeatureEnabled(tx,'usdPro')||!await studioHasPublicOwner(tx,id))return {...result(false,position,pageSize,0,[]),relational:false};
   const rows=await tx.$queryRaw<{payload:Prisma.JsonValue;unambiguous:boolean;relational:boolean;listedCount:number|null}[]>`
    SELECT CASE WHEN authority.active THEN source.payload #- '{studioProfile,works}' ELSE source.payload END AS payload,source."unambiguous",coalesce(authority.active,false) AS relational,authority."listedCount"
    FROM "StudioCatalogueReadSource" source LEFT JOIN "StudioPortfolioAuthority" authority ON authority."studioId"=source."studioId"
    WHERE source."studioId"=${id} LIMIT 2`;
   if(rows.length!==1||!rows[0].unambiguous||!rows[0].relational||!studio(studioMetadataOnly(rows[0].payload)))
    return {...result(false,position,pageSize,0,[]),relational:false};
   const works=await tx.$queryRaw<CanonicalWork[]>`
    SELECT "workId"::text AS id,"legacyAlias",membership,position::text,revision,
      (SELECT coalesce(jsonb_object_agg(e.key,e.value),'{}'::jsonb) FROM jsonb_each(w.payload) e
       WHERE e.key IN ('id','legacyKey','title','description','url','photos')) AS payload,"firstPublishedAt"
    FROM "StudioPortfolioWork" w WHERE "studioId"=${id} AND membership='LISTED'
    ORDER BY position,"workId" LIMIT ${pageSize} OFFSET ${position*pageSize}`;
   const items=works.map(canonicalWorkSummary);
   // A selected historical row which does not satisfy the exact sanitizer
   // cannot be represented as a successful page with contradictory metadata.
   if(items.some(item=>!item))throw new Error('Studio portfolio public projection mismatch');
   return {...result(true,position,pageSize,rows[0].listedCount??0,items),relational:true};
  },{isolationLevel:'RepeatableRead'});
 }
}
