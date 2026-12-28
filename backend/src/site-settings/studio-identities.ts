import {Prisma} from '../generated/prisma/client';
import {mayPublish} from '../participants/publication-consent';

const profileIdentity={id:true,firstName:true,lastName:true,middleName:true,photoUrl:true,mergeAsSource:{select:{targetId:true}}} satisfies Prisma.ParticipantSelect;
export const studioSubmitterSelect={name:true,email:true,emailVerifiedAt:true,isActive:true,participant:{select:profileIdentity}} satisfies Prisma.UserSelect;
export const studioOwnerSelect={isActive:true,participant:{select:{...profileIdentity,isPublic:true,publicationConsent:true,publicationConsentAt:true,publicationConsentVersion:true,publicationRestrictions:true}}} satisfies Prisma.UserSelect;
type Submitter=Prisma.UserGetPayload<{select:typeof studioSubmitterSelect}>;
type Owner=Prisma.UserGetPayload<{select:typeof studioOwnerSelect}>;
const fullName=(person:{lastName:string;firstName:string;middleName:string|null})=>[person.lastName,person.firstName,person.middleName].map(value=>value?.trim()).filter(Boolean).join(' ');

/** ADMIN-only projection. The application FK, never an applicant-supplied
 * label/contact, identifies the sender. Current linked participant is distinct
 * from the account; do not resolve a deleted/merged identity speculatively. */
export function studioApplicationSubmitter(user:Submitter|null|undefined){
 if(!user)return null;
 const person=user.participant?.mergeAsSource?null:user.participant;
 const name=(person&&fullName(person))||user.name?.trim()||null;
 return {name,verifiedEmail:!name&&user.emailVerifiedAt?user.email:null,
  accountVerified:!!user.emailVerifiedAt,accountActive:user.isActive,
  participantId:person?.id??null,hasPhoto:!!person?.photoUrl?.trim()};
}

/** Public allowlist. No account data, consent document, raw photo reference,
 * merge/registry/application IDs or private participant identifier leave here. */
export function publicStudioOwner(user:Owner|null|undefined,version:string|null){
 const person=user?.participant;
 if(!user?.isActive||!person||person.mergeAsSource||!mayPublish(person,'identity',version))return null;
 const name=fullName(person);
 if(!name)return null;
 return {participantId:person.id,name,hasPhoto:mayPublish(person,'profilePhoto',version)&&!!person.photoUrl?.trim()};
}
