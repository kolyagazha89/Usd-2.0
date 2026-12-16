import {jest} from '@jest/globals';
import {Test} from '@nestjs/testing';
import type {INestApplication} from '@nestjs/common';
import request from 'supertest';
import {StudioApplicationsController} from './studio-applications.controller';
import {StudioApplicationsService} from './studio-applications.service';
import {StudioGalleryService} from './studio-gallery.service';

test('multipart accepts one file and photo proxy sends no-store binary',async()=>{
 const id='studio-a0000000-0000-0000-0000-000000000001',photoId='b0000000-0000-0000-0000-000000000002';
 const bytes=Buffer.from('fixture picture');
 const upload=jest.fn<any>().mockResolvedValue({id:photoId});
 const gallery={upload,publicPhoto:jest.fn<any>().mockResolvedValue({body:bytes,contentType:'image/png'})};
 const module=await Test.createTestingModule({controllers:[StudioApplicationsController],providers:[
  {provide:StudioApplicationsService,useValue:{}},{provide:StudioGalleryService,useValue:gallery},
 ]}).compile();
 const app:INestApplication=module.createNestApplication();
 app.use((req:any,_res:any,next:any)=>{req.user={sub:'fixture-owner'};next();});
 await app.init();
 try{
  await request(app.getHttpServer()).post('/studio-applications/me/cabinet/'+id+'/photos')
   .attach('file',bytes,{filename:'photo.png',contentType:'image/png'}).expect(201,{id:photoId});
  expect(upload).toHaveBeenCalledWith('fixture-owner',id,expect.objectContaining({buffer:bytes,mimetype:'image/png'}));
  await request(app.getHttpServer()).get('/studio-applications/public/'+id+'/photos/'+photoId)
   .expect(200).expect('Cache-Control','no-store').expect('X-Content-Type-Options','nosniff').expect('Content-Type','image/png');
 }finally{await app.close();}
});
