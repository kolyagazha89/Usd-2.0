import {ForbiddenException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import {mayPublish} from '../participants/publication-consent';

const profileRequired='Чтобы писать комментарии, откройте публичный профиль участника USD.';

export async function canWriteArticleComment(tx:Prisma.TransactionClient,userId:string,consentVersion:string|null){
 const user=await tx.user.findUnique({where:{id:userId},select:{
  isActive:true,participant:{select:{isPublic:true,publicationConsent:true,publicationConsentAt:true,
   publicationConsentVersion:true,publicationRestrictions:true,mergeAsSource:{select:{targetId:true}}}},
 }});
 return Boolean(user?.isActive&&user.participant&&!user.participant.mergeAsSource&&mayPublish(user.participant,'identity',consentVersion));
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
