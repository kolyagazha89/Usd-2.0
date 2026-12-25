import type {PrismaService} from '../prisma/prisma.service';
import type {PushTemplateKey} from './push-templates';

export const studioAdminCategory='studioApplications';
export const studioDecisionCategory='studioDecisions';
export const studioBacklog='studio-application-backlog:v1';
export const studioRequestPrefix='studio-application-request:';
export const studioDecisionPrefix='studio-application-decision:';
export const studioAdminPath='/admin/partners?section=usd-pro';
export const studioAcceptedPath='/usd-pro?view=studios&cabinet=1';
export const studioDeclinedPath='/usd-pro?view=studios&apply=1';

const idPattern='[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const idRx=new RegExp('^'+idPattern+'$');
const requestRx=new RegExp('^'+studioRequestPrefix+'('+idPattern+')$');
const decisionRx=new RegExp('^'+studioDecisionPrefix+'(accepted|declined):('+idPattern+')$');
export const validStudioId=(id:unknown):id is string=>typeof id==='string'&&idRx.test(id);

/** Read committed applications themselves as the durable source. No precommit network call
 * and no additional write in the application's submit/decision transaction. The indexed
 * eventKey anti-join advances the bounded queue without revisiting the same first page. */
export async function newStudioRequests(db:PrismaService,cutoff:Date,now:Date){
 const since=new Date(+now-86400000);
 return db.$queryRaw<{id:string}[]>`
  SELECT a.id FROM "StudioApplication" a
  WHERE a.state='PENDING' AND a."createdAt">${cutoff} AND a."createdAt" BETWEEN ${since} AND ${now}
  AND EXISTS(SELECT 1 FROM "User" u JOIN "PushSubscription" d ON d."userId"=u.id
    WHERE u.role='ADMIN' AND u."isActive" AND u."emailVerifiedAt" IS NOT NULL AND d.announcements)
  AND NOT EXISTS(SELECT 1 FROM "PushMessage" m WHERE m."eventKey"=${studioRequestPrefix}||a.id)
  ORDER BY a."createdAt",a.id LIMIT 100`;
}
type Decision={id:string;userId:string;state:'ACCEPTED'|'DECLINED'};
export function decisionEvent(row:Decision){
 const accepted=row.state==='ACCEPTED';
 return {eventKey:studioDecisionPrefix+row.state.toLowerCase()+':'+row.id,
  template:(accepted?'studioApplicationAccepted':'studioApplicationDeclined') as PushTemplateKey,
  path:accepted?studioAcceptedPath:studioDeclinedPath,userIds:[row.userId]};
}
export async function newStudioDecisions(db:PrismaService,now:Date,accepted:boolean,declined:boolean){
 if(!accepted&&!declined)return [];
 const since=new Date(+now-86400000);
 return db.$queryRaw<Decision[]>`
  SELECT a.id,a."userId",a.state FROM "StudioApplication" a JOIN "User" u ON u.id=a."userId"
  WHERE a."resolvedAt" BETWEEN ${since} AND ${now}
  AND ((${accepted} AND a.state='ACCEPTED' AND a."partnerId"='studio-'||a.id)
    OR (${declined} AND a.state='DECLINED' AND a."partnerId" IS NULL))
  AND u."isActive" AND u."emailVerifiedAt" IS NOT NULL
  AND EXISTS(SELECT 1 FROM "PushSubscription" d WHERE d."userId"=u.id AND d.announcements)
  AND NOT EXISTS(SELECT 1 FROM "PushMessage" m WHERE m."eventKey"=${studioDecisionPrefix}||lower(a.state::text)||':'||a.id)
  ORDER BY a."resolvedAt",a.id LIMIT 100`;
}

/** Last-read admission while the existing delivery lease is held. Never serialize
 * applicant name, contact, reason, profile, or a particular private application URL. */
export async function studioStillCurrent(db:PrismaService,message:{category:string;eventKey:string;path:string;createdAt:Date},recipientId:string,
 enabled:(key:PushTemplateKey)=>boolean){
 if(process.env.USD_VENUE_LAN_MODE==='true')return false;
 if(message.category===studioAdminCategory){
  if(message.path!==studioAdminPath||!enabled('studioApplicationRequest'))return false;
  const digest=message.eventKey===studioBacklog,match=requestRx.exec(message.eventKey);
  if(!digest&&!match)return false;
  const row=await db.studioApplication.findFirst({where:{state:'PENDING',...(match?{id:match[1]}:{createdAt:{lte:message.createdAt}})},select:{id:true}});
  return Boolean(row);
 }
 if(message.category!==studioDecisionCategory)return false;
 const match=decisionRx.exec(message.eventKey);
 if(!match)return false;
 const accepted=match[1]==='accepted',event=decisionEvent({id:match[2],userId:recipientId,state:accepted?'ACCEPTED':'DECLINED'});
 if(event.path!==message.path||!enabled(event.template))return false;
 const row=await db.studioApplication.findFirst({where:{id:match[2],userId:recipientId,state:accepted?'ACCEPTED':'DECLINED',
  resolvedAt:{not:null,lte:message.createdAt},partnerId:accepted?'studio-'+match[2]:null},select:{id:true}});
 return Boolean(row);
}
