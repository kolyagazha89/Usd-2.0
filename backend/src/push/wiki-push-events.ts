import {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {siteFeatureEnabled} from '../site-settings/feature-controls';

export const wikiDecisionCategory='wikiDecisions';
export const wikiDecisionPrefix='wiki-decision:';
export const wikiDecisionPath='/news?feed=wiki&view=write';
const uuid='[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}';
const keyRx=new RegExp('^'+wikiDecisionPrefix+'('+uuid+'):([1-9][0-9]{0,9})$');
export const wikiDecisionEventKey=(id:string,revision:number)=>wikiDecisionPrefix+id+':'+revision;
export function parseWikiDecisionKey(key:string){
 const match=keyRx.exec(key);if(!match)return null;const revision=Number(match[2]);
 return Number.isSafeInteger(revision)&&revision<=2147483647?{id:match[1],revision}:null;
}
const since=(now:Date)=>new Date(+now-86400000);
// Decisions are committed atomically with their audit event. Author-side updates,
// reverts, discarded drafts, stale decisions and ordinary edits never qualify.
// Compare JSON number exactly; never cast arbitrary metadata text to SQL integer.
const actualDecision=Prisma.sql`a.entity='WikiContribution' AND a."entityId"=c.id
 AND a.metadata->'revision'=to_jsonb(c.revision)
 AND ((a.action='WIKI_ACCEPT' AND c.state='PUBLISHED' AND NOT c.withdrawn AND c."publishedRevision"=c.revision)
 OR (a.action='WIKI_RETURN' AND c.state='RETURNED')
 OR (a.action='WIKI_REJECT' AND c.state='REJECTED')
 OR (a.action='WIKI_WITHDRAWN' AND c.withdrawn))`;
const currentAuthor=Prisma.sql`u.id=c."authorUserId" AND u.role='PARTICIPANT' AND u."isActive"=true AND u."emailVerifiedAt" IS NOT NULL`;
/** Bounded durable scan, advancing past already queued revisions. No article text,
 * participant information, review reason, or arbitrary route leaves the DB. */
export async function newWikiDecisions(db:PrismaService,now:Date){
 if(!await siteFeatureEnabled(db,'wiki'))return [];
 const rows=await db.$queryRaw<{id:string;revision:number;userId:string}[]>`
 SELECT c.id,c.revision,u.id AS "userId"
 FROM "AuditLog" a JOIN "WikiContribution" c ON c.id=a."entityId" JOIN "User" u ON u.id=c."authorUserId"
 WHERE a."createdAt" BETWEEN ${since(now)} AND ${now} AND ${actualDecision} AND ${currentAuthor}
 AND EXISTS(SELECT 1 FROM "PushSubscription" d WHERE d."userId"=u.id AND d.announcements)
 AND NOT EXISTS(SELECT 1 FROM "PushMessage" m WHERE m."eventKey"=${wikiDecisionPrefix}||c.id||':'||c.revision::text)
 ORDER BY a."createdAt",c.id LIMIT 100`;
 return rows.filter(r=>parseWikiDecisionKey(wikiDecisionEventKey(r.id,r.revision))!==null&&typeof r.userId==='string'&&r.userId.length>0);
}
/** Last source read while the existing delivery lease is held. Opt-in remains
 * separately checked on the current subscription, not trusted from the queue. */
export async function wikiDecisionStillCurrent(db:PrismaService,message:{category:string;eventKey:string;path:string;createdAt:Date},recipientId:string,now=new Date()){
 if(message.category!==wikiDecisionCategory||message.path!==wikiDecisionPath||!recipientId)return false;
 const key=parseWikiDecisionKey(message.eventKey);
 if(!key||+message.createdAt<+since(now)||+message.createdAt>+now||!await siteFeatureEnabled(db,'wiki'))return false;
 const rows=await db.$queryRaw<{id:string}[]>`
 SELECT c.id FROM "WikiContribution" c JOIN "User" u ON u.id=c."authorUserId"
 JOIN "AuditLog" a ON a."entityId"=c.id
 WHERE c.id=${key.id} AND c.revision=${key.revision} AND u.id=${recipientId}
 AND a."createdAt" BETWEEN ${since(now)} AND ${message.createdAt}
 AND ${actualDecision} AND ${currentAuthor} LIMIT 1`;
 return rows.length===1;
}
