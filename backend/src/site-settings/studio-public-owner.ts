import {ForbiddenException} from '@nestjs/common';
import {Prisma} from '../generated/prisma/client';
import {publicationVersion} from '../participants/publication-consent';
import {publicStudioOwner,studioOwnerSelect} from './studio-identities';
import {fromStudioApplication} from './studio-placement';

type Db=Prisma.TransactionClient;
export const studioPublicProfileRequired='Для добавления и редактирования студии откройте публичный профиль участника USD и разрешите публикацию имени.';
/** ECMAScript trim's exact whitespace set; PostgreSQL btrim's default only trims spaces. */
const trimCharacters='\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';
export const studioOwnerConsentVersion=async(tx:Pick<Db,'siteSettings'>)=>publicationVersion((await tx.siteSettings.findUnique({where:{id:'default'},select:{legal:true}}))?.legal);
/** Same scope as publicStudioOwner/mayPublish: exact immutable accepted application,
 * linked active account, no merge, explicit current identity consent and real name.
 * Applied before SQL counts/cursors, not after paging. Unowned legacy studio cards
 * have no authority to enter the directory (their separate partner logo survives). */
export function publicStudioOwnerWhere(studioId:Prisma.Sql,version:string|null){
 const document=version?.match(/^publication-v[^@]+@(legal-document-photoProfileConsent-[A-Za-z0-9-]+)$/)?.[1];
 if(!document)return Prisma.sql`FALSE`;
 return Prisma.sql`EXISTS (SELECT 1 FROM "StudioApplication" app
  JOIN "User" owner ON owner.id=app."userId" AND owner."isActive"=true
  JOIN "Participant" person ON person.id=owner."participantId"
  WHERE app."partnerId"=${studioId} AND app."partnerId"='studio-'||app.id AND app.state='ACCEPTED'
  AND app.id~'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
  AND person."isPublic"=true AND person."publicationConsentAt" IS NOT NULL
  AND btrim(coalesce(person."publicationRestrictions",''),${trimCharacters})=''
  AND person."publicationConsent"->'identity'='true'::jsonb
  AND substring(person."publicationConsentVersion" FROM '^publication-v[^@]+@(legal-document-photoProfileConsent-[A-Za-z0-9-]+)$')=${document}
  AND (btrim(coalesce(person."firstName",''),${trimCharacters})<>'' OR btrim(coalesce(person."lastName",''),${trimCharacters})<>'' OR btrim(coalesce(person."middleName",''),${trimCharacters})<>'')
  AND NOT EXISTS(SELECT 1 FROM "ParticipantMergeRedirect" gone WHERE gone."sourceId"=person.id))`;
}
export async function studioHasPublicOwner(tx:Db,id:string,version?:string|null){
 if(!fromStudioApplication(id)||id!==id.toLowerCase())return false;
 const consent=version===undefined?await studioOwnerConsentVersion(tx):version;
 const app=await tx.studioApplication.findFirst({where:{id:id.slice(7),partnerId:id,state:'ACCEPTED'},select:{user:{select:studioOwnerSelect}}});
 return !!publicStudioOwner(app?.user,consent);
}
export async function studioPublicOwnerIds(tx:Db,ids:string[],version:string|null){
 const canonicalIds=ids.filter(id=>fromStudioApplication(id)&&id===id.toLowerCase()).map(id=>id.slice(7));
 if(!version||!canonicalIds.length)return new Set<string>();
 const rows=await tx.studioApplication.findMany({where:{id:{in:canonicalIds},state:'ACCEPTED'},select:{id:true,partnerId:true,user:{select:studioOwnerSelect}}});
 return new Set(rows.filter(row=>row.partnerId==='studio-'+row.id&&!!publicStudioOwner(row.user,version)).map(row=>row.partnerId!));
}
export async function studioActorPublicProfile(tx:Db,userId:string,version?:string|null){
 const consent=version===undefined?await studioOwnerConsentVersion(tx):version;
 const user=await tx.user.findUnique({where:{id:userId},select:studioOwnerSelect});
 return !!publicStudioOwner(user,consent);
}
/** Caller takes the source/settings lock first. Hold the currently linked account
 * and participant rows through mutation, so a concurrent close/relink cannot
 * admit a publication based on stale consent. */
export async function requireStudioPublicProfile(tx:Db,userId:string){
 await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR SHARE`;
 const users=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${userId} AND "isActive"=true FOR SHARE`;
 if(!users.length)throw new ForbiddenException(studioPublicProfileRequired);
 const people=await tx.$queryRaw<{id:string}[]>`SELECT person.id FROM "Participant" person JOIN "User" owner ON owner."participantId"=person.id WHERE owner.id=${userId} FOR SHARE OF person`;
 if(!people.length||!await studioActorPublicProfile(tx,userId))throw new ForbiddenException(studioPublicProfileRequired);
}

/** Public interactions pin both accounts in one globally ordered acquisition,
 * then the accepted application and owner identity. Reciprocal comments/follows
 * cannot invert the user-row lock order. */
export async function lockStudioPublicOwner(tx:Db,id:string,actorId:string,version?:string|null){
 if(!fromStudioApplication(id)||id!==id.toLowerCase())return false;
 const consent=version===undefined?await studioOwnerConsentVersion(tx):version;
 const app=await tx.studioApplication.findFirst({where:{id:id.slice(7),partnerId:id,state:'ACCEPTED'},select:{userId:true}});
 if(!app)return false;
 const users=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id IN (${Prisma.join([...new Set([actorId,app.userId])])}) AND "isActive" ORDER BY id FOR UPDATE`;
 if(!users.some(row=>row.id===actorId)||!users.some(row=>row.id===app.userId))return false;
 const matches=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "StudioApplication" WHERE id=${id.slice(7)} AND "partnerId"=${id} AND "userId"=${app.userId} AND state='ACCEPTED' FOR SHARE`;
 if(!matches.length)return false;
 const people=await tx.$queryRaw<{id:string}[]>`SELECT person.id FROM "Participant" person JOIN "User" owner ON owner."participantId"=person.id WHERE owner.id=${app.userId} FOR SHARE OF person`;
 return !!people.length&&await studioActorPublicProfile(tx,app.userId,consent);
}
