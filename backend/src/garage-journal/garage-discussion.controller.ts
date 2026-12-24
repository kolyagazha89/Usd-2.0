import {Body,Controller,Delete,Get,Header,Param,Patch,Post,Put,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Public} from '../auth/public.decorator';
import {Roles} from '../auth/roles.decorator';
import {EditGarageCommentDto,GarageCommentDto,GarageReportDto,ResolveGarageReportDto} from './garage-discussion.dto';
import {GarageDiscussionService} from './garage-discussion.service';

const story='cars/:carId/articles/:entryId';

@Controller('garage-journal')
export class GarageDiscussionController{
 constructor(private readonly service:GarageDiscussionService){}

 @Public()
 @Header('Cache-Control','no-store')
 @Get(story+'/discussion')
 read(@Param('carId') carId:string,@Param('entryId') entryId:string,@Query('page') page?:string){
  return this.service.publicThread(carId,entryId,page);
 }

 @Roles('PARTICIPANT')
 @Header('Cache-Control','private, no-store')
 @Get(story+'/discussion/me')
 readMine(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('entryId') entryId:string,@Query('page') page?:string){
  return this.service.memberThread(req.user,carId,entryId,page);
 }

 @Public()
 @Header('Cache-Control','no-store')
 @Get(story+'/comments/:rootId/replies')
 replies(@Param('carId') carId:string,@Param('entryId') entryId:string,@Param('rootId') rootId:string,@Query('page') page?:string){
  return this.service.publicReplies(carId,entryId,rootId,page);
 }

 @Roles('PARTICIPANT')
 @Header('Cache-Control','private, no-store')
 @Get(story+'/comments/:rootId/replies/me')
 repliesMine(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('entryId') entryId:string,@Param('rootId') rootId:string,@Query('page') page?:string){
  return this.service.memberReplies(req.user,carId,entryId,rootId,page);
 }

 @Roles('PARTICIPANT')
 @Put(story+'/comments/:id/reaction')
 likeComment(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('entryId') entryId:string,@Param('id') id:string){
  return this.service.setCommentReaction(req.user,carId,entryId,id,true);
 }

 @Roles('PARTICIPANT')
 @Delete(story+'/comments/:id/reaction')
 unlikeComment(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('entryId') entryId:string,@Param('id') id:string){
  return this.service.setCommentReaction(req.user,carId,entryId,id,false);
 }

 @Roles('PARTICIPANT')
 @Put(story+'/reaction')
 like(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('entryId') entryId:string){
  return this.service.setReaction(req.user,carId,entryId,true);
 }

 @Roles('PARTICIPANT')
 @Delete(story+'/reaction')
 unlike(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('entryId') entryId:string){
  return this.service.setReaction(req.user,carId,entryId,false);
 }

 @Roles('PARTICIPANT')
 @Post(story+'/comments')
 add(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('entryId') entryId:string,@Body() dto:GarageCommentDto){
  return this.service.createComment(req.user,carId,entryId,dto);
 }

 @Roles('PARTICIPANT')
 @Patch(story+'/comments/:commentId')
 edit(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('entryId') entryId:string,@Param('commentId') commentId:string,@Body() dto:EditGarageCommentDto){
  return this.service.editComment(req.user,carId,entryId,commentId,dto);
 }

 @Roles('PARTICIPANT')
 @Post(story+'/reports')
 report(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('entryId') entryId:string,@Body() dto:GarageReportDto){
  return this.service.report(req.user,carId,entryId,dto);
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
