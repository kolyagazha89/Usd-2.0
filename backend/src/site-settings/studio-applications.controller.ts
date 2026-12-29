import {FileInterceptor} from '@nestjs/platform-express';
import type {Response} from 'express';
import {Public} from '../auth/public.decorator';
import {StudioGalleryService,studioPhotoMaxBytes} from './studio-gallery.service';
import {Body,Controller,Get,Header,Param,Patch,Post,Query,Req,Res,UploadedFile,UseInterceptors} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {StudioApplyDto,StudioCabinetDto,StudioDecisionDto,StudioLogoDto,StudioOwnerVisibilityDto,StudioWorkDocumentDto,StudioWorkOrderDto,StudioWorkVisibilityDto,StudioAdminVisibilityDto,StudioCanonicalDocumentDto,StudioCanonicalVisibilityDto,StudioCanonicalOrderDto} from './studio-applications.dto';
import {StudioApplicationsService} from './studio-applications.service';

@Controller('studio-applications')
export class StudioApplicationsController{
 constructor(private readonly service:StudioApplicationsService,private readonly gallery:StudioGalleryService){}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('me')
 mine(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.service.mine(req.user,page);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Post('me')
 submit(@Req() req:AuthenticatedRequest,@Body() dto:StudioApplyDto){return this.service.submit(req.user,dto);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('me/cabinet')
 cabinet(@Req() req:AuthenticatedRequest){return this.service.cabinet(req.user);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Patch('me/cabinet/:id')
 saveCabinet(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:StudioCabinetDto){
  return this.service.saveCabinet(req.user,id,dto);
 }
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Patch('me/cabinet/:id/visibility')
 setOwnerVisibility(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:StudioOwnerVisibilityDto){
  return this.service.setOwnerVisibility(req.user,id,dto);
 }
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Patch('me/cabinet/:id/works/:workId/document')
 saveDocument(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Param('workId') workId:string,@Body() dto:StudioWorkDocumentDto){
  return this.service.saveDocument(req.user,id,workId,dto);
 }
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Patch('me/cabinet/:id/works/:workId/visibility')
 setVisibility(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Param('workId') workId:string,@Body() dto:StudioWorkVisibilityDto){
  return this.service.saveDocument(req.user,id,workId,dto);
 }
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Patch('me/cabinet/:id/works/order')
 orderWorks(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:StudioWorkOrderDto){
  return this.service.orderWorks(req.user,id,dto);
 }
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('me/cabinet/:id/portfolio')
 portfolio(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Query('membership') membership?:string,@Query('cursor') cursor?:string){
  return this.service.portfolio(req.user,id,membership,cursor);
 }
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('me/cabinet/:id/portfolio/:workId')
 portfolioWork(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Param('workId') workId:string){
  return this.service.portfolioWork(req.user,id,workId);
 }
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Patch('me/cabinet/:id/portfolio/:workId/document')
 canonicalDocument(@Req() req:AuthenticatedRequest,@Param('id')id:string,@Param('workId') workId:string,@Body() dto:StudioCanonicalDocumentDto){
  return this.service.saveCanonicalDocument(req.user,id,workId,dto);
 }
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Patch('me/cabinet/:id/portfolio/:workId/visibility')
 canonicalVisibility(@Req() req:AuthenticatedRequest,@Param('id')id:string,@Param('workId') workId:string,@Body() dto:StudioCanonicalVisibilityDto){
  return this.service.moveCanonicalDocument(req.user,id,workId,dto);
 }
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Patch('me/cabinet/:id/portfolio/order')
 canonicalOrder(@Req() req:AuthenticatedRequest,@Param('id')id:string,@Body() dto:StudioCanonicalOrderDto){
  return this.service.orderCanonicalWorks(req.user,id,dto);
 }
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Post('me/cabinet/:id/photos')
 @UseInterceptors(FileInterceptor('file',{limits:{fileSize:studioPhotoMaxBytes,files:1,fields:0,parts:2}}))
 uploadPhoto(@Req() req:AuthenticatedRequest,@Param('id') id:string,@UploadedFile() file?:{buffer:Buffer;mimetype:string}){
  return this.gallery.upload(req.user.sub,id,file);
 }
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Post('me/cabinet/:id/logo')
 @UseInterceptors(FileInterceptor('file',{limits:{fileSize:studioPhotoMaxBytes,files:1,fields:0,parts:2}}))
 uploadLogo(@Req() req:AuthenticatedRequest,@Param('id') id:string,@UploadedFile() file?:{buffer:Buffer;mimetype:string}){
  return this.gallery.upload(req.user.sub,id,file,'logo');
 }
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Patch('me/cabinet/:id/logo')
 setLogo(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:StudioLogoDto){
  return this.service.setLogo(req.user,id,dto);
 }
 @Roles('PARTICIPANT') @Get('me/cabinet/:id/photos/:photoId')
 async privatePhoto(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Param('photoId') photoId:string,@Res() response:Response){
  response.setHeader('Cache-Control','private, no-store');
  this.sendPhoto(response,await this.gallery.ownerPhoto(req.user.sub,id,photoId));
 }
 @Public() @Get('public/:id/photos/:photoId')
 async publicPhoto(@Param('id') id:string,@Param('photoId') photoId:string,@Res() response:Response){
  response.setHeader('Cache-Control','no-store');
  this.sendPhoto(response,await this.gallery.publicPhoto(id,photoId));
 }
 private sendPhoto(response:Response,photo:{body:Buffer;contentType:string}){
  response.setHeader('Content-Type',photo.contentType);
  response.setHeader('X-Content-Type-Options','nosniff');
  response.send(photo.body);
 }
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin')
 queue(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.service.queue(req.user,page);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/owner/:id')
 adminOwner(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.adminOwner(req.user,id);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/registry')
 registry(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.service.registry(req.user,page);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/registry/:id')
 registryDetail(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.registryDetail(req.user,id);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Patch('admin/registry/:id/visibility')
 registryVisibility(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:StudioAdminVisibilityDto){return this.service.registryVisibility(req.user,id,dto);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Patch('admin/:id')
 decide(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:StudioDecisionDto){return this.service.decide(req.user,id,dto);}
}
