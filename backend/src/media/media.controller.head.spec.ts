import {jest} from '@jest/globals';
import {request} from 'node:http';
import {Test} from '@nestjs/testing';
import {ForbiddenException} from '@nestjs/common';
import {MediaController} from './media.controller';
import {MediaService} from './media.service';

describe('public HEAD HTTP routing',()=>{
 it('uses metadata only, preserves conditional response, and never leaks revoked length',async()=>{
  const body=Buffer.alloc(10*1024*1024,65);
  const service={getPublicMediaFile:jest.fn<()=>Promise<any>>().mockResolvedValue({body,contentType:'image/png'}),getPublicMediaMetadata:jest.fn<()=>Promise<any>>().mockResolvedValue({length:body.length,contentType:'image/png'})};
  const module=await Test.createTestingModule({controllers:[MediaController],providers:[{provide:MediaService,useValue:service}]}).compile();
  const app=module.createNestApplication({logger:false});
  await app.listen(0,'127.0.0.1');
  try{
   const url=(await app.getUrl())+'/media/public-file/CAR_PHOTO/car';
   const head=await fetch(url,{method:'HEAD'});
   expect(head.status).toBe(200);expect(await head.arrayBuffer()).toHaveProperty('byteLength',0);
   expect(head.headers.get('content-length')).toBe(String(body.length));expect(head.headers.get('cache-control')).toBe('no-store');
   expect(service.getPublicMediaMetadata).toHaveBeenCalledTimes(1);expect(service.getPublicMediaFile).not.toHaveBeenCalled();
   const get=await fetch(url);expect((await get.arrayBuffer()).byteLength).toBe(body.length);
   const etag=get.headers.get('etag');expect(etag).toBeTruthy();
   const conditional=await new Promise<number|undefined>((resolve,reject)=>{const req=request(url,{method:'HEAD',headers:{'if-none-match':etag!}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode))});req.on('error',reject);req.end()});
   expect(conditional).toBe(304);expect(service.getPublicMediaFile).toHaveBeenCalledTimes(2);
   const site=await fetch((await app.getUrl())+'/media/public-file/SITE_ASSET/site-banner',{method:'HEAD'});expect(site.status).toBe(200);expect(service.getPublicMediaFile).toHaveBeenCalledTimes(3);expect(service.getPublicMediaMetadata).toHaveBeenCalledTimes(1);
   const range=await fetch(url,{method:'HEAD',headers:{range:'bytes=0-4'}});expect(range.status).toBe(200);expect(service.getPublicMediaFile).toHaveBeenCalledTimes(4);expect(service.getPublicMediaMetadata).toHaveBeenCalledTimes(1);
   service.getPublicMediaMetadata.mockRejectedValueOnce(new ForbiddenException('revoked'));
   const revoked=await fetch(url,{method:'HEAD'});expect(revoked.status).toBe(403);expect(revoked.headers.get('content-length')).not.toBe(String(body.length));expect(revoked.headers.get('cache-control')).toBe('no-store');
  }finally{await app.close();}
 });
});
