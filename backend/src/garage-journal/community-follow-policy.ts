import type {Prisma} from '../generated/prisma/client';

export function communityAthleteWhere(document:string):Prisma.ParticipantWhereInput{
 return {isPublic:true,mergeAsSource:null,publicationConsentAt:{not:null},publicationConsentVersion:{endsWith:document},
  AND:[{OR:[{publicationRestrictions:null},{publicationRestrictions:''}]},{publicationConsent:{path:['identity'],equals:true}}]};
}
export function communityGarageFollowing(userId:string,teamsEnabled:boolean):Prisma.CarWhereInput{
 const OR:Prisma.CarWhereInput[]=[
  {garageFollowers:{some:{userId}}},
  {participant:{communityFollowers:{some:{userId}}}},
 ];
 if(teamsEnabled)OR.push({participant:{teamMembership:{status:'APPROVED',team:{isActive:true,communityFollowers:{some:{userId}}}}}});
 return {OR};
}
