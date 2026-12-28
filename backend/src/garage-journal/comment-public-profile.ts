import {ForbiddenException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import {consentMatchesPublicationDocument,mayPublish} from '../participants/publication-consent';

const profileRequired='Чтобы писать комментарии и оставлять реакции, откройте публичный профиль участника USD.';

/** Use the current immutable document, including valid historical legal-version
 * prefixes. PostgreSQL DISTINCT returns only matching version/blank-condition
 * strings, not participant IDs or consent payloads. Query-time filtering keeps
 * pagination, counts and direct target admission consistent. */
export async function publicCommentUserWhere(tx:Prisma.TransactionClient,consentVersion:string|null):Promise<Prisma.UserWhereInput>{
 const match=/^publication-v[^@]+@(legal-document-photoProfileConsent-[A-Za-z0-9-]+)$/.exec(consentVersion??'');
 if(!match)return {id:{in:[]}};
 const pattern='^publication-v[^@]+@'+match[1]+'$';
 // JavaScript trim whitespace set (not locale-dependent SQL [:space:]).
 const blank='^[\\u0009-\\u000d \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]*$'.replace(/\\u([0-9a-f]{4})/g,(_match,value)=>String.fromCharCode(parseInt(value,16)));
 const rows=await tx.$queryRaw<{version:string;restrictions:string|null;blankName:string|null}[]>`
  SELECT DISTINCT "publicationConsentVersion" AS version, "publicationRestrictions" AS restrictions,
   CASE WHEN "firstName" ~ ${blank} THEN "firstName" ELSE NULL END AS "blankName"
  FROM "Participant" WHERE "isPublic" AND "publicationConsentAt" IS NOT NULL
  AND "publicationConsentVersion" ~ ${pattern}
  AND ("publicationRestrictions" IS NULL OR "publicationRestrictions" ~ ${blank})
 `;
 const valid=rows.filter(row=>consentMatchesPublicationDocument(row.version,consentVersion)&&!String(row.restrictions??'').trim());
 const versions=[...new Set(valid.map(row=>row.version))];
 const restrictions=[...new Set(valid.flatMap(row=>row.restrictions==null?[]:[row.restrictions]))];
 const blankNames=[...new Set(['',...valid.flatMap(row=>typeof row.blankName==='string'&&!row.blankName.trim()?[row.blankName]:[])])];
 return {isActive:true,participant:{is:{isPublic:true,mergeAsSource:null,firstName:{notIn:blankNames},publicationConsentAt:{not:null},publicationConsentVersion:{in:versions},
  AND:[{OR:[{publicationRestrictions:null},{publicationRestrictions:{in:restrictions}}]},
   {publicationConsent:{path:['identity'],equals:true}}]}}};
}

export async function canWriteArticleComment(tx:Prisma.TransactionClient,userId:string,consentVersion:string|null){
 const user=await tx.user.findUnique({where:{id:userId},select:{
  isActive:true,participant:{select:{firstName:true,isPublic:true,publicationConsent:true,publicationConsentAt:true,
   publicationConsentVersion:true,publicationRestrictions:true,mergeAsSource:{select:{targetId:true}}}},
 }});
 return Boolean(user?.isActive&&user.participant?.firstName?.trim()&&!user.participant.mergeAsSource&&mayPublish(user.participant,'identity',consentVersion));
}

/** The caller already holds the account row lock for comment quota/idempotency.
 * Hold the linked participant row through INSERT so closing the profile or
 * revoking consent cannot race a new comment. Never authorize from a JWT claim. */
export async function requireArticleCommentProfile(tx:Prisma.TransactionClient,userId:string,consentVersion:string|null){
 const locked=await tx.$queryRaw<{id:string}[]>`
  SELECT person.id FROM "Participant" person
  JOIN "User" account ON account."participantId"=person.id
  WHERE account.id=${userId} AND account."isActive"=true
  FOR SHARE OF person
 `;
 if(!locked.length||!await canWriteArticleComment(tx,userId,consentVersion))throw new ForbiddenException(profileRequired);
}
