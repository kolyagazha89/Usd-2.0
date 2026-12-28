import {Prisma} from '../src/generated/prisma/client';
import type {PrismaService} from '../src/prisma/prisma.service';
const document='legal-document-photoProfileConsent-owner-gate-fixture';
export const publicStudioFixtureLegal={legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{targetId:document,url:'/test/consent'}}};
export const publicFixtureConsent=(doc=document)=>({isPublic:true,publicationConsent:{identity:true},publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@'+doc,publicationRestrictions:null});
export const fixtureParticipantId=(user:string)=>'fixture-public-'+user;
export async function openFixtureProfile(db:PrismaService,user:string,doc=document){
 const current=await db.user.findUniqueOrThrow({where:{id:user},select:{participantId:true}});
 const id=current.participantId??fixtureParticipantId(user);
 await db.participant.upsert({where:{id},create:{id,firstName:'Участник',lastName:'Тестовый',...publicFixtureConsent(doc)},update:publicFixtureConsent(doc)});
 await db.user.update({where:{id:user},data:{participantId:id}});return id;
}
export const canonicalLegacyStudio={both:'studio-f1000000-0000-4000-8000-000000000001',ipv6:'studio-f1000000-0000-4000-8000-000000000002',long:'studio-f1000000-0000-4000-8000-000000000003',mixed:'studio-f0000000-0000-4000-8000-000000000008'};
export async function acceptedPublicFixtureCards(db:PrismaService,rows:any[]){
 if(!rows.length)return;
 const ids=rows.map(row=>({row,id:row.id.slice(7),user:'fixture-owner-'+row.id.slice(7)}));
 if(ids.some(x=>!/^studio-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x.row.id)))throw Error('canonical synthetic studio ID required');
 await db.participant.createMany({data:ids.map(x=>({id:fixtureParticipantId(x.user),firstName:'Владелец',lastName:'Тестовый',...publicFixtureConsent()}))});
 await db.user.createMany({data:ids.map(x=>({id:x.user,email:x.user+'@example.invalid',role:'PARTICIPANT',passwordHash:'fixture-only',emailVerifiedAt:new Date(),participantId:fixtureParticipantId(x.user)}))});
 await db.studioApplication.createMany({data:ids.map(x=>({id:x.id,userId:x.user,partnerId:x.row.id,name:typeof x.row.name==='string'?x.row.name:'Студия автозвука',nameKey:'fixture-'+x.id,profile:x.row.studioProfile??{},state:'ACCEPTED',resolvedAt:new Date()}))});
}
/** Applied after the original populated migration fixture's exact 263-user assertion.
 * Preserve manual cards as negative cases; equivalent actual accepted cards keep
 * the original 264-item scale/pagination proof instead of weakening it. */
export async function preparePopulatedStudioOwners(db:PrismaService){
 const users=await db.user.findMany({where:{role:'PARTICIPANT',participantId:null},select:{id:true}});
 await db.participant.createMany({data:users.map(u=>({id:fixtureParticipantId(u.id),firstName:'Владелец',lastName:'Тестовый',...publicFixtureConsent()}))});
 if(users.length)await db.$executeRaw`UPDATE "User" SET "participantId"='fixture-public-'||id WHERE id IN (${Prisma.join(users.map(u=>u.id))}) AND "participantId" IS NULL`;
 const settings=await db.siteSettings.findUniqueOrThrow({where:{id:'default'}}),rows=settings.partners as any[];
 const oldIds=['manual-both','legacy-ipv6','legacy-'+'x'.repeat(120)],newIds=[canonicalLegacyStudio.both,canonicalLegacyStudio.ipv6,canonicalLegacyStudio.long];
 const added=oldIds.map((id,i)=>({...rows.find(row=>row.id===id),id:newIds[i],studioPlacement:'USD_PRO'}));
 const mixed=rows.find(row=>row.id===canonicalLegacyStudio.mixed&&row.tier==='STUDIO');
 if(added.some(row=>!row.studioProfile)||!mixed)throw Error('Expected legacy studio fixtures missing');
 await acceptedPublicFixtureCards(db,[...added,mixed]);
 await db.siteSettings.update({where:{id:'default'},data:{legal:publicStudioFixtureLegal,partners:[...rows,...added]}});
}
