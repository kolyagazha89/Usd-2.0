import {BadRequestException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '../generated/prisma/client';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {PrismaService} from '../prisma/prisma.service';
import {siteFeatureEnabled} from './feature-controls';
import {publicPartner} from './studio-placement';
import {asStudioObject} from './studio-photo-registry';
import {readStudioWorks} from './studio-profile';
import {lockStudioForPublicWrite,sourceStudioRows} from './studio-source';

type Db=Prisma.TransactionClient;
type Actor=AuthenticatedRequest['user'];
export type StudioFeedQuery={city?:string;service?:string;q?:string;cursor?:string;following?:string};
const size=24,scanLimit=96,maxKey=9223372036854775807n;
const missing=()=>new NotFoundException('Студия недоступна.');
const route=/^[a-z0-9_-]{1,128}$/i;
function text(value:unknown,max:number){
 if(value===undefined)return '';
 if(typeof value!=='string'||value.length>max||/[\u0000-\u001f\u007f]/.test(value))throw new BadRequestException('Некорректный фильтр ленты.');
 return value.trim();
}
function cursor(value:unknown){
 if(value===undefined||value==='')return null;
 if(typeof value!=='string'||!/^([1-9][0-9]{0,18})$/.test(value)||BigInt(value)>maxKey)throw new BadRequestException('Некорректная страница ленты.');
 return BigInt(value);
}
// The public catalogue accepts exact decoded historical IDs, including
// Unicode and escaped path characters. Discussion topics still use their
// existing narrower token grammar below; never infer IDs by splitting URLs.
function validStudioId(id:unknown):id is string{
 return typeof id==='string'&&id.length<=160&&Boolean(id.trim())&&id!=='.'&&id!=='..'&&!/[\u0000-\u001f\u007f]/.test(id);
}
function profile(payload:unknown){
 const row=asStudioObject(payload);
 if(!validStudioId(row.id))return null;
 const published=publicPartner(row,true)?.studioProfile;
 return published?{row,published}:null;
}
type Candidate={sequence:bigint;studioId:string;identity:string;routeKey:string;payload:Prisma.JsonValue};
function workCard(candidate:Candidate){
 const scoped=profile(candidate.payload);if(!scoped||scoped.row.id!==candidate.studioId)return null;
 const {row,published}=scoped,works=published.works,rawWorks=readStudioWorks(asStudioObject(row.studioProfile).works);
 const matches=works?.flatMap((work,index)=>(work.id??'project-'+(index+1))===candidate.routeKey?[index]:[])??[];
 if(matches.length!==1||!route.test(candidate.routeKey)||!rawWorks)return null;
 const index=matches[0],work=works![index],canonical=rawWorks[index]?.id??null;
 // A stored alias is only the public route; likes/comments belong to immutable UUID.
 if(candidate.identity!==(canonical?'uuid:'+canonical:'route:'+candidate.routeKey))return null;
 const topic=canonical&&route.test(candidate.studioId)?candidate.studioId+':'+canonical:null;
 const cleanName=typeof row.name==='string'?row.name.trim():'';
 const excerpt=work.description||work.articleBlocks?.flatMap(block=>'text' in block&&typeof block.text==='string'?[block.text]:[]).join(' ')||'';
 return {topic,studioId:candidate.studioId,studioName:cleanName.slice(0,160)||'Студия автозвука',
  city:published.city,services:published.services,workId:canonical,routeKey:candidate.routeKey,
  title:work.title,coverPhotoId:work.photos?.[0]?.id??null,excerpt:excerpt.slice(0,240),
  // Only a first-observed sort position is known; legacy publication dates are not fabricated.
  publishedAt:null as string|null};
}

@Injectable()
export class StudioSocialService{
 constructor(private readonly db:PrismaService){}
 private async requireActor(tx:Db,actor:Actor,lock=false){
  const found=lock?await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND "isActive" FOR UPDATE`:
   await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND "isActive"`;
  if(!found.length)throw new ForbiddenException();
 }
 async status(){return {protocol:1,enabled:await siteFeatureEnabled(this.db,'usdPro')};}
 async feed(query:StudioFeedQuery={},actor?:Actor){
  const city=text(query.city,80),service=text(query.service,64),q=text(query.q,100),after=cursor(query.cursor);
  if(query.following!==undefined&&query.following!=='1')throw new BadRequestException('Некорректный режим ленты.');
  if(query.following&&!actor)throw new ForbiddenException();
  return this.db.$transaction(async tx=>{
   if(!await siteFeatureEnabled(tx,'usdPro'))return {protocol:1,enabled:false,items:[],nextCursor:null};
   if(actor)await this.requireActor(tx,actor);
   const following=query.following==='1';
   // Index-led, small candidate window. Join the authoritative read view in the
   // same MVCC snapshot. A corrupted/stale projection cannot expose a hidden work.
   const rows=await tx.$queryRaw<Candidate[]>(Prisma.sql`
    WITH picked AS (
      SELECT f.* FROM "StudioFeedWork" f WHERE f.present
       AND (${after}::bigint IS NULL OR f.sequence<${after}::bigint)
       AND (usd_studio_search_key(${city})='' OR f."cityKey"=usd_studio_search_key(${city}))
       AND (usd_studio_search_key(${service})='' OR f."serviceKeys" @> ARRAY[usd_studio_search_key(${service})])
       AND position(usd_studio_search_key(${q}) IN f."searchKey")>0
       ${following?Prisma.sql`AND EXISTS (SELECT 1 FROM "StudioFollow" x WHERE x."studioId"=f."studioId" AND x."userId"=${actor!.sub})`:Prisma.empty}
       ORDER BY f.sequence DESC LIMIT ${scanLimit+1}
    )
    SELECT picked.sequence,picked."studioId",picked.identity,picked."routeKey",source.payload
    FROM picked LEFT JOIN LATERAL (
      SELECT e.payload FROM "StudioCatalogueReadSource" e WHERE e."studioId"=picked."studioId"
       AND e."directoryCandidate" AND e."unambiguous" AND NOT EXISTS (
         SELECT 1 FROM "StudioCatalogueReadSource" other WHERE other."studioId"=e."studioId" AND other."sourcePosition"<>e."sourcePosition")
       LIMIT 1
    ) source ON true ORDER BY picked.sequence DESC`);
   // Invalid/ambiguous historical rows can consume the bounded scan window.
   // Return the position of the last inspected row, not the last visible one.
   const cards:NonNullable<ReturnType<typeof workCard>>[]=[];
   let scanned=0;
   for(const candidate of rows.slice(0,scanLimit)){
    scanned++;
    const card=workCard(candidate);if(card)cards.push(card);
    if(cards.length===size)break;
   }
   const nextCursor=rows.length>scanned&&scanned>0?rows[scanned-1].sequence.toString():null;
   const topics=[...new Set(cards.flatMap(c=>c.topic?[c.topic]:[]))],studios=[...new Set(cards.map(c=>c.studioId))];
   const [likes,comments,votes,follows]=await Promise.all([
    topics.length?tx.studioWorkReaction.groupBy({by:['topic'],where:{topic:{in:topics},user:{isActive:true}},_count:{_all:true}}):[],
    topics.length?tx.studioWorkComment.groupBy({by:['topic'],where:{topic:{in:topics},isReply:false,rootId:null,state:'VISIBLE',user:{isActive:true}},_count:{_all:true}}):[],
    actor&&topics.length?tx.studioWorkReaction.findMany({where:{userId:actor.sub,topic:{in:topics}},select:{topic:true}}):[],
    actor&&studios.length?tx.$queryRaw<{studioId:string}[]>`SELECT "studioId" FROM "StudioFollow" WHERE "userId"=${actor.sub} AND "studioId" IN (${Prisma.join(studios)})`:[],
   ]);
   const lc=new Map(likes.map(x=>[x.topic,x._count._all])),cc=new Map(comments.map(x=>[x.topic,x._count._all]));
   const voted=new Set(votes.map(x=>x.topic)),followed=new Set(follows.map(x=>x.studioId));
   return {protocol:1,enabled:true,nextCursor,items:cards.map(({topic,...card})=>({...card,
    likes:topic?(lc.get(topic)??0):null,commentCount:topic?(cc.get(topic)??0):null,
    ...(actor?{following:followed.has(card.studioId),...(topic?{liked:voted.has(topic)}:{})}:{})}))};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async follow(actor:Actor,id:string,action:'read'|'follow'|'unfollow'){
  if(!validStudioId(id))throw missing();
  const write=action!=='read';
  return this.db.$transaction(async tx=>{
   // Follow/unfollow and publishing share a source lock, matching discussions.
   const rows=write?await lockStudioForPublicWrite(tx,id):await sourceStudioRows(tx,id);
   if(!await siteFeatureEnabled(tx,'usdPro'))throw missing();
   await this.requireActor(tx,actor,write);
   const visible=rows.length===1&&!!profile(rows[0]);
   if(!visible){
    if(action!=='unfollow')throw missing();
    // A user can remove their own stale relationship without learning whether
    // an invisible or missing studio exists, or how many followers it has.
    await tx.$executeRaw`DELETE FROM "StudioFollow" WHERE "userId"=${actor.sub} AND "studioId"=${id}`;
    return {following:false,followers:0};
   }
   if(action==='follow')await tx.$executeRaw`INSERT INTO "StudioFollow" ("userId","studioId") VALUES (${actor.sub},${id}) ON CONFLICT DO NOTHING`;
   if(action==='unfollow')await tx.$executeRaw`DELETE FROM "StudioFollow" WHERE "userId"=${actor.sub} AND "studioId"=${id}`;
   const [state]=await tx.$queryRaw<{following:boolean;followers:bigint}[]>`SELECT
      EXISTS(SELECT 1 FROM "StudioFollow" x WHERE x."studioId"=${id} AND x."userId"=${actor.sub}) AS following,
      count(*) AS followers FROM "StudioFollow" f JOIN "User" u ON u.id=f."userId" AND u."isActive" WHERE f."studioId"=${id}`;
   return {following:state.following,followers:Number(state.followers)};
  },write?{}:{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
}
