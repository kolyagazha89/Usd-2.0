import {Body,Controller,Delete,Get,Header,Param,Patch,Post,Put,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Public} from '../auth/public.decorator';
import {Roles} from '../auth/roles.decorator';
import {EditGarageCommentDto,GarageCommentDto,GarageReportDto,ResolveGarageReportDto} from '../garage-journal/garage-discussion.dto';
import {StudioDiscussionService} from './studio-discussion.service';

const story='studios/:studioId/works/:workId';

@Controller('studio-discussions')
export class StudioDiscussionController{
 constructor(private readonly service:StudioDiscussionService){}

 @Public()
 @Header('Cache-Control','no-store')
 @Get(story+'/discussion')
 read(@Param('studioId') studioId:string,@Param('workId') workId:string,@Query('page') page?:string){
  return this.service.read(studioId,workId,page);
 }

 @Roles('PARTICIPANT')
 @Header('Cache-Control','private, no-store')
 @Get(story+'/discussion/me')
 readMine(@Req() req:AuthenticatedRequest,@Param('studioId') studioId:string,@Param('workId') workId:string,@Query('page') page?:string){
  return this.service.read(studioId,workId,page,req.user);
 }

 @Public()
 @Header('Cache-Control','no-store')
 @Get(story+'/comments/:rootId/replies')
 replies(@Param('studioId') studioId:string,@Param('workId') workId:string,@Param('rootId') rootId:string,@Query('page') page?:string){
  return this.service.read(studioId,workId,page,undefined,rootId);
 }

 @Roles('PARTICIPANT')
 @Header('Cache-Control','private, no-store')
 @Get(story+'/comments/:rootId/replies/me')
 repliesMine(@Req() req:AuthenticatedRequest,@Param('studioId') studioId:string,@Param('workId') workId:string,@Param('rootId') rootId:string,@Query('page') page?:string){
  return this.service.read(studioId,workId,page,req.user,rootId);
 }

 @Roles('PARTICIPANT')
 @Put(story+'/comments/:id/reaction')
 likeComment(@Req() req:AuthenticatedRequest,@Param('studioId') studioId:string,@Param('workId') workId:string,@Param('id') id:string){
  return this.service.reaction(req.user,studioId,workId,true,id);
 }

 @Roles('PARTICIPANT')
 @Delete(story+'/comments/:id/reaction')
 unlikeComment(@Req() req:AuthenticatedRequest,@Param('studioId') studioId:string,@Param('workId') workId:string,@Param('id') id:string){
  return this.service.reaction(req.user,studioId,workId,false,id);
 }

 @Roles('PARTICIPANT')
 @Put(story+'/reaction')
 like(@Req() req:AuthenticatedRequest,@Param('studioId') studioId:string,@Param('workId') workId:string){
  return this.service.reaction(req.user,studioId,workId,true);
 }

 @Roles('PARTICIPANT')
 @Delete(story+'/reaction')
 unlike(@Req() req:AuthenticatedRequest,@Param('studioId') studioId:string,@Param('workId') workId:string){
  return this.service.reaction(req.user,studioId,workId,false);
 }

 @Roles('PARTICIPANT')
 @Post(story+'/comments')
 add(@Req() req:AuthenticatedRequest,@Param('studioId') studioId:string,@Param('workId') workId:string,@Body() dto:GarageCommentDto){
  return this.service.add(req.user,studioId,workId,dto);
 }

 @Roles('PARTICIPANT')
 @Patch(story+'/comments/:commentId')
 edit(@Req() req:AuthenticatedRequest,@Param('studioId') studioId:string,@Param('workId') workId:string,@Param('commentId') commentId:string,@Body() dto:EditGarageCommentDto){
  return this.service.edit(req.user,studioId,workId,commentId,dto);
 }

 @Roles('PARTICIPANT')
 @Post(story+'/reports')
 report(@Req() req:AuthenticatedRequest,@Param('studioId') studioId:string,@Param('workId') workId:string,@Body() dto:GarageReportDto){
  return this.service.report(req.user,studioId,workId,dto);
 }

 @Roles('ADMIN')
 @Header('Cache-Control','private, no-store')
 @Get('admin/reports')
 moderation(@Req() req:AuthenticatedRequest,@Query('page') page?:string){
  return this.service.moderation(req.user,page);
 }

 @Roles('ADMIN')
 @Patch('admin/reports/:reportId')
 resolve(@Req() req:AuthenticatedRequest,@Param('reportId') reportId:string,@Body() dto:ResolveGarageReportDto){
  return this.service.resolve(req.user,reportId,dto);
 }
}
