import {Body,Controller,ForbiddenException,Get,Header,Param,Patch,Post,Query,Req,Res,UploadedFile,UseInterceptors} from '@nestjs/common';
import {FileInterceptor} from '@nestjs/platform-express';
import type {Response} from 'express';
import {Public} from '../auth/public.decorator';
import {Roles} from '../auth/roles.decorator';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {WikiCreateDto,WikiDecisionDto,WikiRevisionDto,WikiSaveDto,WikiWithdrawDto} from './wiki-contribution.dto';
import {WikiContributionService} from './wiki-contributions.service';

@Controller('wiki')
export class WikiContributionController {
 constructor(private readonly service:WikiContributionService){}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('me')
 mine(@Req() req:AuthenticatedRequest,@Query() query:{page?:string}){return this.service.mine(req.user,query.page);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Post('me')
 create(@Req() req:AuthenticatedRequest,@Body() dto:WikiCreateDto){return this.service.create(req.user,dto);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('me/:id')
 own(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.own(req.user,id);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Patch('me/:id')
 save(@Req() req:AuthenticatedRequest,@Param('id')id:string,@Body() dto:WikiSaveDto){return this.service.save(req.user,id,dto);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Post('me/:id/discard')
 discard(@Req() req:AuthenticatedRequest,@Param('id')id:string,@Body() dto:WikiRevisionDto){return this.service.discard(req.user,id,dto);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Post('me/:id/revert')
 revert(@Req() req:AuthenticatedRequest,@Param('id')id:string,@Body() dto:WikiRevisionDto){return this.service.revert(req.user,id,dto);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Post('me/:id/submit')
 submit(@Req() req:AuthenticatedRequest,@Param('id')id:string,@Body() dto:WikiRevisionDto){return this.service.submit(req.user,id,dto);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Post('me/:id/photos')
 @UseInterceptors(FileInterceptor('file',{limits:{fileSize:5*1024*1024,files:1,fields:0,parts:2}}))
 upload(@Req() req:AuthenticatedRequest,@Param('id')id:string,@UploadedFile() file?:{buffer:Buffer;mimetype:string}){return this.service.upload(req.user,id,file);}
 @Roles('PARTICIPANT') @Get('me/:id/photos/:photo')
 async privatePhoto(@Req()req:AuthenticatedRequest,@Param('id')id:string,@Param('photo')photo:string,@Res()res:Response){
  if(req.user.role!=='PARTICIPANT')throw new ForbiddenException();
  res.setHeader('Cache-Control','private, no-store');this.send(res,await this.service.photo(id,photo,req.user));
 }
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin')
 queue(@Req()req:AuthenticatedRequest,@Query() query:{page?:string}){return this.service.queue(req.user,query.page);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/published')
 publishedQueue(@Req()req:AuthenticatedRequest,@Query() query:{page?:string}){return this.service.publishedQueue(req.user,query.page);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/:id/published')
 publishedDetail(@Req()req:AuthenticatedRequest,@Param('id')id:string){return this.service.publishedDetail(req.user,id);}
 @Roles('ADMIN') @Get('admin/:id/published/photos/:photo')
 async approvedPhoto(@Req()req:AuthenticatedRequest,@Param('id')id:string,@Param('photo')photo:string,@Res()res:Response){
  if(req.user.role!=='ADMIN')throw new ForbiddenException();
  res.setHeader('Cache-Control','private, no-store');this.send(res,await this.service.photo(id,photo,req.user,'published'));
 }
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Post('admin/:id/withdraw')
 withdraw(@Req()req:AuthenticatedRequest,@Param('id')id:string,@Body() dto:WikiWithdrawDto){return this.service.withdraw(req.user,id,dto);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Patch('admin/:id')
 decide(@Req() req:AuthenticatedRequest,@Param('id')id:string,@Body() dto:WikiDecisionDto){return this.service.decide(req.user,id,dto);}
 @Roles('ADMIN') @Get('admin/:id/photos/:photo')
 async reviewPhoto(@Req()req:AuthenticatedRequest,@Param('id')id:string,@Param('photo')photo:string,@Res()res:Response){
  if(req.user.role!=='ADMIN')throw new ForbiddenException();
  res.setHeader('Cache-Control','private, no-store');this.send(res,await this.service.photo(id,photo,req.user));
 }
 @Public() @Header('Cache-Control','no-store') @Get('public')
 list(@Query() query:{page?:string;topic?:string;q?:string}){return this.service.list({page:query.page,topic:query.topic,q:query.q});}
 @Public() @Header('Cache-Control','no-store') @Get('public/:id')
 detail(@Param('id')id:string){return this.service.detail(id);}
 @Public() @Get('public/:id/photos/:photo')
 async publicPhoto(@Param('id')id:string,@Param('photo')photo:string,@Res()res:Response){
  res.setHeader('Cache-Control','no-store');this.send(res,await this.service.photo(id,photo));
 }
 private send(res:Response,photo:{body:Buffer;contentType:string}){
  res.setHeader('Content-Type',photo.contentType);res.setHeader('X-Content-Type-Options','nosniff');res.send(photo.body);
 }
}
