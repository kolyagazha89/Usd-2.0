import {jest} from '@jest/globals';
import {ConflictException,NotFoundException} from '@nestjs/common';
import {catalogRevision} from './catalog-concurrency';
import {StudioApplicationsService} from './studio-applications.service';
import {publicPartner} from './studio-placement';

const ownerLegal={legalApproved:true,legalVersion:'fixture-v1',documents:{photoProfileConsent:{url:'https://example.test/consent',targetId:'legal-document-photoProfileConsent-fixture'}}};
const publicOwner={isActive:true,participant:{id:'fixture-participant',firstName:'Иван',lastName:'Тестов',middleName:null,photoUrl:null,mergeAsSource:null,isPublic:true,publicationConsent:{identity:true},publicationConsentAt:new Date('2025-01-01'),publicationConsentVersion:'publication-vfixture-v1@legal-document-photoProfileConsent-fixture',publicationRestrictions:null}};
const ownerLock=async(strings:TemplateStringsArray)=>/FROM "User"|FROM "Participant"/.test(strings.join(''))?[{id:'fixture-owner'}]:[];


const applicationId='b0000000-0000-4000-8000-000000000001',id='studio-'+applicationId;
const profile={city:'Тюмень',services:['Настройка DSP'],verifiedOn:'2025-01-01',contactUrl:'https://example.test/contact',
 works:[{title:'Публичная работа',url:'https://example.test/work',rawMetadata:{keep:true}}]};
const row={id,name:'Студия',tier:'STUDIO',isActive:true,isPublished:true,studioProfile:profile};
const owner={sub:'studio-owner',role:'PARTICIPANT'} as const;
const flag='USD_STUDIO_OWNER_VISIBILITY_ENABLED',prior=process.env[flag];
afterEach(()=>{if(prior===undefined)delete process.env[flag];else process.env[flag]=prior});

test('owner changes exact fresh row, not private app/archives or editorial flags, and prevents stale restore',async()=>{
 let rows:Record<string,unknown>[]=[{...row,isPublished:false},{id:'other',keep:true}];
 const findApp=jest.fn<any>().mockResolvedValue(null);
 const write=jest.fn<any>().mockImplementation(async ({data})=>({partners:rows=data.partners}));
 const audit=jest.fn<any>();
 const lock=jest.fn<any>().mockResolvedValue(0);
 const tx={$executeRaw:lock,$queryRaw:ownerLock,user:{findUnique:async()=>publicOwner},studioRegistry:{findUnique:async()=>null},studioApplication:{findFirst:findApp},
  siteSettings:{findUnique:async()=>({partners:rows,legal:ownerLegal}),update:write},auditLog:{create:audit}};
 const svc=new StudioApplicationsService({$transaction:(callback:(arg:typeof tx)=>unknown)=>callback(tx)} as never);
 const revision=catalogRevision(rows[0]),hide={revision,hidden:true};
 delete process.env[flag];
 await expect(svc.setOwnerVisibility(owner,id,hide)).rejects.toBeInstanceOf(NotFoundException);
 expect(lock).not.toHaveBeenCalled();
 process.env[flag]='true';
 await expect(svc.setOwnerVisibility(owner,id,hide)).rejects.toBeInstanceOf(NotFoundException);
 expect(findApp).toHaveBeenCalledWith({where:{id:applicationId,userId:owner.sub,state:'ACCEPTED',partnerId:id},select:{id:true}});
 findApp.mockResolvedValue({id:applicationId});
 const paused=await svc.setOwnerVisibility(owner,id,hide);
 expect(lock.mock.invocationCallOrder[0]).toBeLessThan(findApp.mock.invocationCallOrder[0]);
 expect(paused).toMatchObject({ownerHidden:true,ownerVisibilityVersion:1,isPublished:false,isActive:true});
 expect(rows[0].studioProfile).toBe(profile);
 expect(rows[1]).toEqual({id:'other',keep:true});
 await expect(svc.setOwnerVisibility(owner,id,{revision,hidden:false})).rejects.toBeInstanceOf(ConflictException);
 const original=paused!.revision;
 expect(await svc.setOwnerVisibility(owner,id,{revision:original,hidden:true})).toMatchObject({revision:original,ownerVisibilityVersion:1});
 expect(write).toHaveBeenCalledTimes(1);
 const restored=await svc.setOwnerVisibility(owner,id,{revision:original,hidden:false});
 expect(restored).toMatchObject({ownerHidden:false,ownerVisibilityVersion:2,isPublished:false,isActive:true});
 expect(restored!.revision).not.toBe(revision);
 expect(publicPartner(rows[0],true)).toBeNull();
 expect(write).toHaveBeenCalledTimes(2);
 expect(audit).toHaveBeenCalledTimes(2);
});
