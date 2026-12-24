import {createHash} from 'node:crypto';
import type {PrismaService} from '../prisma/prisma.service';

// Model this as a short-lived sports locator only. A LAN package never has
// the central raw locator or any Market credential/checkout authorization.
export type VenueUsdIdEntry={participantId:string;digest:string};
const stagePattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const tokenPattern=/^[a-f0-9]{48}$/;
const validityMs=72*60*60*1000;

export function venueUsdIdDigest(stageId:string,token:string):string{
 return createHash('sha256').update('usd:venue-usd-id:v1\0').update(stageId).update('\0').update(token).digest('hex');
}

type LocalIndexDb=Pick<PrismaService,'siteSettings'|'auditLog'|'$queryRaw'>;

async function readInstalledSnapshot(db:LocalIndexDb,expectedStageId:string|undefined,now:number){
 const active=await db.$queryRaw<{stageId:string}[]>`SELECT stage_id AS "stageId" FROM venue_private.active_stage WHERE singleton=true`;
 if(active.length!==1)return null;
 const {stageId}=active[0];
 if(!stagePattern.test(stageId)||(expectedStageId&&stageId!==expectedStageId))return null;
 const settings=await db.siteSettings.findUnique({where:{id:'default'},select:{registration:true}});
 const registration=asRecord(settings?.registration);
 const snapshot=asRecord(registration?.venueUsdIdSnapshot);
 if(!snapshot||snapshot.stageId!==stageId||typeof snapshot.generatedAt!=='string'||typeof snapshot.expiresAt!=='string'||
    typeof snapshot.packageSha256!=='string'||!/^[a-f0-9]{64}$/.test(snapshot.packageSha256))return null;
 const start=Date.parse(snapshot.generatedAt),end=Date.parse(snapshot.expiresAt);
 if(!Number.isFinite(start)||!Number.isFinite(end)||!Number.isFinite(now)||start>now+5*60*1000||
    end<=now||end<=start||end-start>validityMs)return null;
 const entries=asRecord(snapshot.entries);
 if(!entries)return null;
 // A valid signed export is not proof of installation. Match the private
 // projection to the receipt committed by the authorized LAN importer.
 const receipt=await db.auditLog.findFirst({where:{
  entity:'Stage',entityId:stageId,action:{in:['VENUE_STAGE_PACKAGE_IMPORTED','VENUE_PARTICIPANT_DIRECTORY_IMPORTED']},
  AND:[
   {metadata:{path:['sha256'],equals:snapshot.packageSha256}},
   {metadata:{path:['venueUsdIdGeneratedAt'],equals:snapshot.generatedAt}},
   {metadata:{path:['venueUsdIdExpiresAt'],equals:snapshot.expiresAt}},
  ],
 },select:{id:true}});
 return receipt?{stageId,validUntil:snapshot.expiresAt,entries}:null;
}

function indexedParticipant(snapshot:NonNullable<Awaited<ReturnType<typeof readInstalledSnapshot>>>,token:string){
 const digest=venueUsdIdDigest(snapshot.stageId,token);
 const id=Object.hasOwn(snapshot.entries,digest)?snapshot.entries[digest]:null;
 return typeof id==='string'&&stagePattern.test(id)?id:null;
}

export async function readVenueUsdId(db:LocalIndexDb,stageId:string,token:string,now=Date.now()):Promise<string|null>{
 if(!stagePattern.test(stageId)||!tokenPattern.test(token))return null;
 const snapshot=await readInstalledSnapshot(db,stageId,now);
 return snapshot?indexedParticipant(snapshot,token):null;
}

function asRecord(value:unknown):Record<string,unknown>|null{
 return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;
}
