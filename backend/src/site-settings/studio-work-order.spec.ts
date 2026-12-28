import {jest} from '@jest/globals';
import {ConflictException,NotFoundException} from '@nestjs/common';
import {catalogRevision} from './catalog-concurrency';
import {cabinetWorkId} from './studio-owner-reader-floor';
import {StudioApplicationsService} from './studio-applications.service';
import {publicPartner} from './studio-placement';
import {readStudioWorks} from './studio-profile';
import {reorderStudioWorks} from './studio-work-order';

const ownerLegal={legalApproved:true,legalVersion:'fixture-v1',documents:{photoProfileConsent:{url:'https://example.test/consent',targetId:'legal-document-photoProfileConsent-fixture'}}};
const publicOwner={isActive:true,participant:{id:'fixture-participant',firstName:'Иван',lastName:'Тестов',middleName:null,photoUrl:null,mergeAsSource:null,isPublic:true,publicationConsent:{identity:true},publicationConsentAt:new Date('2025-01-01'),publicationConsentVersion:'publication-vfixture-v1@legal-document-photoProfileConsent-fixture',publicationRestrictions:null}};
const ownerLock=async(strings:TemplateStringsArray)=>/FROM "User"|FROM "Participant"/.test(strings.join(''))?[{id:'fixture-owner'}]:[];


const uuid=(n:number)=>'da000000-0000-4000-8000-'+String(n).padStart(12,'0');
const legacy={title:'Архивная галерея',url:'https://example.test/one',
 publishedAt:'2025-01-21T11:00:00Z',unrecognizedEditorialField:{keep:true}};
const article={id:uuid(2),legacyKey:'project-4',title:'Статья',description:'Результат',
 url:'https://example.test/two',articleFormat:2,articleBlocks:[{kind:'paragraph',text:'Результат',runs:[{text:'Результат',bold:true}]}],
 createdAt:'2025-01-25T09:00:00Z',updatedAt:'2025-01-28T10:00:00Z'};
const other={title:'Вторая галерея',url:'https://example.test/three',unknownFutureFormat:19};
const works=[legacy,article,other],ids=readStudioWorks(works)!.map(cabinetWorkId);
const studio={tier:'STUDIO',studioPlacement:'USD_PRO',id:'studio-'+uuid(1),isActive:true,isPublished:true,name:'Тестовая студия',
 studioProfile:{verifiedOn:'2025-01-01',contactUrl:'https://example.test/',city:'Тюмень',services:['DSP'],works,unknownField:'keep'}};
const paths=(items:unknown[])=>publicPartner({...studio,studioProfile:{...studio.studioProfile,works:items}},true)!
 .studioProfile!.works!.map((w,i)=>w.id??'project-'+(i+1));

test('move only raw work rows and anchor positional links before moving',()=>{
 const next=reorderStudioWorks(works,[ids[2],ids[0],ids[1]])!;
 expect(next).toEqual([{...other,id:ids[2],legacyKey:'project-3'},{...legacy,id:ids[0],legacyKey:'project-1'},article]);
 expect(next[2]).toBe(article);
 expect(paths(next)).toEqual(['project-3','project-1','project-4']);
 expect(readStudioWorks(next)!.map(cabinetWorkId)).toEqual([ids[2],ids[0],ids[1]]);
 expect(paths(reorderStudioWorks(next,ids)!)).toEqual(paths(works));
 expect(works[0]).toBe(legacy);
});

test('reject incomplete, duplicate, foreign or already ambiguous orders and avoid rewriting on no-op',()=>{
 for(const bad of [[ids[0]], [ids[0],ids[0],ids[2]], [...ids,uuid(4)], [uuid(4),...ids.slice(1)]])
  expect(()=>reorderStudioWorks(works,bad)).toThrow(ConflictException);
 expect(()=>reorderStudioWorks([{...legacy,legacyKey:'project-4'},article],ids.slice(0,2))).toThrow(ConflictException);
 expect(()=>reorderStudioWorks('unreadable',[])).toThrow(ConflictException);
 expect(reorderStudioWorks(works,ids)).toBeNull();
 expect(reorderStudioWorks(undefined,[])).toBeNull();
});

test('read only the accepted application binding, check the feature lock and revision, never write the archive',async()=>{
 const originalArchive={studioWorkArchive:[{...article,id:uuid(9)}],studioWorkUploads:[]};
 const neighbours=[studio,{id:'different-studio',customData:{keep:true}}];
 const write=jest.fn<any>();const archiveWrite=jest.fn<any>();
 const findApplication=jest.fn<any>().mockResolvedValue(null);
 const lock=jest.fn<any>().mockResolvedValue(0);let enabled=true;
 const tx={
  $executeRaw:lock,$queryRaw:ownerLock,user:{findUnique:async()=>publicOwner},studioRegistry:{findUnique:async()=>null},
  siteSettings:{findUnique:async()=>({partners:neighbours,legal:ownerLegal,navigation:{featureControls:{usdPro:enabled}}}),update:write},
  studioApplication:{findFirst:findApplication,update:archiveWrite},
 };
 const svc=new StudioApplicationsService({$transaction:(fn:(client:typeof tx)=>unknown)=>fn(tx)} as never);
 const owner={sub:'accepted-owner',role:'PARTICIPANT',customRoleId:'judge-1'} as const;
 const revision=catalogRevision(studio),order={workIds:[ids[2],ids[1],ids[0]],revision};
 await expect(svc.orderWorks(owner,studio.id,order)).rejects.toBeInstanceOf(NotFoundException);
 expect(findApplication).toHaveBeenCalledWith({where:{id:uuid(1),userId:owner.sub,state:'ACCEPTED',partnerId:studio.id},select:{id:true}});
 findApplication.mockResolvedValue({id:uuid(1),profile:originalArchive});
 enabled=false;await expect(svc.orderWorks(owner,studio.id,order)).rejects.toBeInstanceOf(NotFoundException);
 enabled=true;await expect(svc.orderWorks(owner,studio.id,{...order,revision:'0'.repeat(64)})).rejects.toBeInstanceOf(ConflictException);
 await expect(svc.orderWorks(owner,studio.id,{...order,workIds:[ids[0]]})).rejects.toBeInstanceOf(ConflictException);
 await expect(svc.orderWorks(owner,studio.id,{...order,workIds:ids})).resolves.toMatchObject({revision});
 expect(write).not.toHaveBeenCalled();
 write.mockImplementation(async ({data})=>({partners:data.partners}));
 const result=await svc.orderWorks(owner,studio.id,order);
 expect(result!.profile.works!.map(w=>w.id)).toEqual(order.workIds);
 const written=write.mock.calls[0][0].data.partners;
 expect(written[1]).toBe(neighbours[1]);
 expect(written[0].studioProfile).toMatchObject({unknownField:'keep',works:[{id:ids[2]},article,{id:ids[0]}]});
 expect(result!.revision).toBe(catalogRevision(written[0]));
 expect(archiveWrite).not.toHaveBeenCalled();
 expect(lock).toHaveBeenCalledTimes(6);
 expect(lock.mock.invocationCallOrder[0]).toBeLessThan(findApplication.mock.invocationCallOrder[0]);
});
