import {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {featureEnabled,featureControlsFromNavigation} from '../site-settings/feature-controls';
import {fromStudioApplication,publicPartner} from '../site-settings/studio-placement';
import {asStudioObject} from '../site-settings/studio-photo-registry';
import {mayPublish,publicationVersion} from './publication-consent';
import {publicStudioOwnerWhere} from '../site-settings/studio-public-owner';

export type PublicOwnedStudio={id:string;name:string};

type Source={studioId:string;publicMeta:Prisma.JsonValue;unambiguous:boolean};
/** Reuse the public catalogue's authoritative read source and sanitizer.
 * No draft application names, private upload metadata, or user IDs are returned. */
export function projectPublicOwnedStudios(rows:Source[]):PublicOwnedStudio[]{
 const counts=new Map<string,number>();
 for(const row of rows)counts.set(row.studioId,(counts.get(row.studioId)??0)+1);
 return rows.flatMap(row=>{
  const raw=asStudioObject(row.publicMeta);
  if(!row.unambiguous||counts.get(row.studioId)!==1||!fromStudioApplication(row.studioId)||
     raw.id!==row.studioId||!publicPartner(raw,true)?.studioProfile)return [];
  return [{id:row.studioId,name:typeof raw.name==='string'&&raw.name.trim()?raw.name:'Студия автозвука'}];
 });
}

/** Query only the currently linked account and its accepted, server-generated
 * studio IDs. Repeat the privacy and feature checks in the same read snapshot
 * as the ownership lookup, so a stale profile/application cannot add a badge. */
export async function publicOwnedStudios(db:PrismaService,participantId:string):Promise<PublicOwnedStudio[]>{
 if(process.env.USD_VENUE_LAN_MODE==='true')return [];
 return db.$transaction(async tx=>{
  const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{navigation:true,legal:true}});
  if(!featureEnabled('usdPro',featureControlsFromNavigation(settings?.navigation)))return [];
  const participant=await tx.participant.findUnique({where:{id:participantId},select:{
   isPublic:true,publicationConsent:true,publicationConsentAt:true,publicationConsentVersion:true,
   publicationRestrictions:true,mergeAsSource:{select:{targetId:true}},
  }});
  if(participant?.mergeAsSource||!mayPublish(participant,'identity',publicationVersion(settings?.legal)))return [];
  const rows=await tx.$queryRaw<Source[]>(Prisma.sql`
   SELECT source."studioId",source."publicMeta",source."unambiguous"
   FROM "User" owner JOIN "StudioApplication" app ON app."userId"=owner.id
   JOIN "StudioCatalogueReadSource" source ON source."studioId"=app."partnerId"
   WHERE owner."participantId"=${participantId} AND owner."isActive"
    AND app.state='ACCEPTED' AND app."partnerId"='studio-'||app.id
    AND ${publicStudioOwnerWhere(Prisma.sql`source."studioId"`,publicationVersion(settings?.legal))}
   ORDER BY source."sortOrder",source."nameKey" COLLATE "C",source."studioId",source."sourcePosition"`);
  return projectPublicOwnedStudios(rows);
 },{isolationLevel:'RepeatableRead'});
}
