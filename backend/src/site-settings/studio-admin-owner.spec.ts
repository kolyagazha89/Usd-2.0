import {jest} from "@jest/globals";
import {ForbiddenException,NotFoundException} from '@nestjs/common';
import {StudioApplicationsService} from './studio-applications.service';
const id='studio-a0000000-0000-4000-8000-000000000001';
const admin={sub:'admin',role:'ADMIN'} as any;
const owner={name:'Account label',isActive:true,participant:{id:'participant-id',firstName:'Иван',lastName:'Иванов',middleName:null,photoUrl:'private-media-key',mergeAsSource:null,isPublic:true,publicationConsent:{identity:true},publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-owner-proof',publicationRestrictions:null}};
function fixture(){
 const tx={
  studioRegistry:{findUnique:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue({active:true,payload:{id,tier:'STUDIO'}})},
  siteSettings:{findUnique:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue({legal:{legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{targetId:'legal-document-photoProfileConsent-owner-proof',url:'/consent'}}}})},
  studioApplication:{findFirst:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue({user:owner})}
 };
 const db={$transaction:jest.fn(async(fn:any,options:any)=>{expect(options).toEqual({isolationLevel:'RepeatableRead'});return fn(tx)})};
 return {service:new StudioApplicationsService(db as any),tx,db};
}
describe('studio admin owner identity',()=>{
 it('queries the canonical accepted application and projects only admin identity allowlist',async()=>{
  const {service,tx}=fixture();
  expect(await service.adminOwner(admin,id)).toEqual({studioId:id,owner:{participantId:'participant-id',name:'Иванов Иван',hasPhoto:true,accountActive:true,publicProfile:true}});
  expect(tx.studioApplication.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:id.slice(7),partnerId:id,state:'ACCEPTED'}}));
 });
 it('keeps current private owner identifiable without exposing any raw fields',async()=>{
  const {service,tx}=fixture();
  tx.studioApplication.findFirst.mockResolvedValue({user:{...owner,participant:{...owner.participant,isPublic:false}}});
  expect(await service.adminOwner(admin,id)).toEqual({studioId:id,owner:{participantId:'participant-id',name:'Иванов Иван',hasPhoto:true,accountActive:true,publicProfile:false}});
 });
 it('reports an owning account without linked/merged profile without guessing a destination',async()=>{
  const {service,tx}=fixture();
  tx.studioApplication.findFirst.mockResolvedValue({user:{...owner,isActive:false,participant:{...owner.participant,mergeAsSource:{targetId:'other-id'}}}});
  expect(await service.adminOwner(admin,id)).toEqual({studioId:id,owner:{participantId:null,name:'Account label',hasPhoto:false,accountActive:false,publicProfile:false}});
 });
 it('distinguishes existing legacy editorial studio without owner from nonexistent/nonstudio',async()=>{
  const {service,tx}=fixture();
  tx.studioRegistry.findUnique.mockResolvedValue(null);
  tx.siteSettings.findUnique.mockResolvedValue({partners:[{id:'manual',tier:'STUDIO'},{id:'partner',tier:'REGULAR'},{id,tier:'STUDIO'}]});
  expect(await service.adminOwner(admin,'manual')).toEqual({studioId:'manual',owner:null});
  expect(tx.studioApplication.findFirst).not.toHaveBeenCalled();
  tx.studioApplication.findFirst.mockResolvedValue(null);
  expect(await service.adminOwner(admin,id)).toEqual({studioId:id,owner:null});
  await expect(service.adminOwner(admin,'partner')).rejects.toBeInstanceOf(NotFoundException);
  await expect(service.adminOwner(admin,'missing')).rejects.toBeInstanceOf(NotFoundException);
 });
 it('rejects nonadmin before any private read',async()=>{
  const {service,db}=fixture();
  await expect(service.adminOwner({sub:'owner',role:'PARTICIPANT'} as any,id)).rejects.toBeInstanceOf(ForbiddenException);
  expect(db.$transaction).not.toHaveBeenCalled();
 });
});
