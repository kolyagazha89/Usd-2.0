import { jest } from '@jest/globals';
import { MediaController } from './media.controller';
import { MediaTargetType } from '../generated/prisma/enums';

describe('team gallery HTTP cache boundary',()=>{
 it('never caches a photo that ADMIN may unpublish or remove',async()=>{
  const service:any={
   getPublicMediaFile:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue({
    body:Buffer.from([0x89,0x50,0x4e,0x47]),contentType:'image/png',
   }),
  };
  const controller=new MediaController(service);
  const setHeader=jest.fn();const send=jest.fn();
  await controller.publicFile(MediaTargetType.SITE_ASSET,
   'team-post-00000000-0000-4000-8000-000000000112-00000000-0000-4000-8000-000000000113',
   {setHeader,send} as any);
  expect(setHeader).toHaveBeenCalledWith('Cache-Control','no-store');
  expect(setHeader).toHaveBeenCalledWith('X-Content-Type-Options','nosniff');
  expect(send).toHaveBeenCalledTimes(1);
 });

 it.each([
  [MediaTargetType.CAR_PHOTO,'car'],
  [MediaTargetType.PARTICIPANT_PHOTO,'person'],
  [MediaTargetType.SITE_ASSET,'team-post-image'],
  [MediaTargetType.SITE_ASSET,'garage-journal-image'],
 ] as const)('marks revocable denied responses no-store before media retrieval (%s)',async (type,target)=>{
  const error=new Error('revoked');
  const service:any={getPublicMediaFile:jest.fn<(...args:any[])=>Promise<any>>().mockRejectedValue(error)};
  const response={setHeader:jest.fn(),send:jest.fn()};
  await expect(new MediaController(service).publicFile(type,target,response as any)).rejects.toBe(error);
  expect(response.setHeader).toHaveBeenCalledWith('Cache-Control','no-store');
  expect(response.send).not.toHaveBeenCalled();
 });

 it.each([MediaTargetType.CAR_PHOTO, MediaTargetType.PARTICIPANT_PHOTO])(
  'disables stale public caches for replaceable %s images',async(type)=>{
   const service:any={getPublicMediaFile:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue({
    body:Buffer.from([0x89,0x50,0x4e,0x47]),contentType:'image/png',
   })};
   const controller=new MediaController(service);
   const setHeader=jest.fn();const send=jest.fn();
   await controller.publicFile(type,'entity-1',{setHeader,send} as any);
   expect(setHeader).toHaveBeenCalledWith('Cache-Control','no-store');
   expect(send).toHaveBeenCalledTimes(1);
  });

});


describe('live delegated media upload permission boundary',()=>{
 it.each([
  [{media:['view']},false], [{media:['create']},true], [{media:['*']},true],
  [{media:{create:true}},true], [{media:{create:'*'}},true], [{media:{create:false}},false],
  [null,false], [{siteSettings:['create']},false],
 ] as const)('uses the current media.create permission for upload completion %j', async (permissions,allowed)=>{
  const service:any={prepare:jest.fn(),complete:jest.fn(),uploadThroughApi:jest.fn()};
  const controller=new MediaController(service);
  const req:any={user:{sub:'staff',role:'PARTICIPANT',customRoleId:'role-id',customRole:{permissions}},headers:{'content-type':'image/png'},body:Buffer.from([137,80,78,71])};
  await controller.prepare(req,{targetType:MediaTargetType.SITE_ASSET,targetId:'site-banner',contentType:'image/png'} as any);
  await controller.complete(req,{uploadToken:'token'});
  await controller.uploadThroughApi(req,'token');
  expect(service.prepare).toHaveBeenCalledWith('staff','PARTICIPANT',MediaTargetType.SITE_ASSET,'site-banner','image/png',allowed);
  expect(service.complete).toHaveBeenCalledWith('staff','PARTICIPANT','token',allowed);
  expect(service.uploadThroughApi).toHaveBeenCalledWith('staff','PARTICIPANT','token',req.body,'image/png',allowed);
 });
});
