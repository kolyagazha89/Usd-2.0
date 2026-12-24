import {GarageLabService} from './garage-lab.service';
import {GarageLabDecisionDto,GarageLabRequestDto} from './garage-lab.dto';
import {CommunityFollowService} from './community-follow.service';
import {Body,Controller,Delete,Get,Header,Param,Patch,Post,Put,Query,Req} from '@nestjs/common';
import {Public} from '../auth/public.decorator';
import {Roles} from '../auth/roles.decorator';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {GarageJournalDraftDto,GarageJournalOwnerDto,GarageJournalReviewDto,GarageJournalRichDraftDto,GarageJournalRichPublishDto} from './garage-journal.dto';
import {CreateGarageProjectStepDto,UpdateGarageProjectStepDto} from './garage-project.dto';
import {GarageProjectService} from './garage-project.service';
import {GarageJournalService} from './garage-journal.service';

@Controller('garage-journal')
export class GarageJournalController {
 constructor(private readonly service:GarageJournalService,private readonly project:GarageProjectService,private readonly community:CommunityFollowService,private readonly lab:GarageLabService){}
 @Public()
 @Header('Cache-Control','no-store')
 @Get('cars/:carId/public')
 published(@Param('carId') carId:string,@Query('page') page?:string){return this.service.published(carId,page);}

 @Public()
 @Header('Cache-Control','no-store')
 @Get('cars/:carId/public/:id')
 article(@Param('carId') carId:string,@Param('id') id:string,@Query('format') format?:string){return this.service.published(carId,undefined,id,format==='2');}

 @Public()
 @Header('Cache-Control','no-store')
 @Get('public/feed')
 feed(@Query('page') page?:string){return this.service.feed(page);}

 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('cars/:carId/project/:id/lab')
 listLab(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('id') id:string){return this.lab.list(req.user,carId,id);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Post('cars/:carId/project/:id/lab')
 submitLab(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('id') id:string,@Body() dto:GarageLabRequestDto){
  return this.lab.submit(req.user,carId,id,dto);
 }
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/lab')
 labQueue(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.lab.queue(req.user,page);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Patch('admin/lab/:id')
 labDecision(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:GarageLabDecisionDto){
  return this.lab.decide(req.user,id,dto);
 }

 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('feed/following/teams')
 followedTeamNews(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.community.teamNews(req.user,page);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('community/:kind/:id/follow')
 communityState(@Req() req:AuthenticatedRequest,@Param('kind') kind:string,@Param('id') id:string){return this.community.action(req.user,kind,id,'read');}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Put('community/:kind/:id/follow')
 communityFollow(@Req() req:AuthenticatedRequest,@Param('kind') kind:string,@Param('id') id:string){return this.community.action(req.user,kind,id,'follow');}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Delete('community/:kind/:id/follow')
 communityUnfollow(@Req() req:AuthenticatedRequest,@Param('kind') kind:string,@Param('id') id:string){return this.community.action(req.user,kind,id,'unfollow');}
 @Roles('PARTICIPANT')
 @Header('Cache-Control','private, no-store')
 @Get('feed/following')
 following(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.service.followingFeed(req.user,page);}

 @Roles('PARTICIPANT')
 @Header('Cache-Control','private, no-store')
 @Get('feed/following/cars')
 followedCars(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.service.followedCars(req.user,page);}

 @Roles('PARTICIPANT')
 @Header('Cache-Control','private, no-store')
 @Get('cars/:carId/follow')
 followState(@Req() req:AuthenticatedRequest,@Param('carId') carId:string){return this.service.followState(req.user,carId);}

 @Roles('PARTICIPANT')
 @Put('cars/:carId/follow')
 follow(@Req() req:AuthenticatedRequest,@Param('carId') carId:string){return this.service.followCar(req.user,carId);}

 @Roles('PARTICIPANT')
 @Delete('cars/:carId/follow')
 unfollow(@Req() req:AuthenticatedRequest,@Param('carId') carId:string){return this.service.unfollowCar(req.user,carId);}

 @Roles('PARTICIPANT')
 @Header('Cache-Control','no-store')
 @Get('cars/:carId/mine')
 mine(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Query('page') page?:string){return this.service.mine(req.user,carId,page);}

 @Roles('PARTICIPANT')
 @Header('Cache-Control','private, no-store')
 @Get('cars/:carId/mine/:id')
 mineById(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('id') id:string){
  return this.service.mineById(req.user,carId,id);
 }

 @Roles('PARTICIPANT')
 @Post('cars/:carId/entries')
 create(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Body() dto:GarageJournalDraftDto){return this.service.create(req.user,carId,dto);}

 @Roles('PARTICIPANT')
 @Patch('cars/:carId/entries/:id')
 edit(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('id') id:string,@Body() dto:GarageJournalOwnerDto){
  return this.service.ownerAction(req.user,carId,id,dto);
 }

 @Roles('PARTICIPANT')
 @Header('Cache-Control','private, no-store')
 @Get('cars/:carId/entries/:id/document')
 editorDocument(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('id') id:string){
  return this.service.richDraft(req.user,carId,id);
 }

 @Roles('PARTICIPANT')
 @Header('Cache-Control','private, no-store')
 @Put('cars/:carId/entries/:id/document')
 saveEditorDocument(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('id') id:string,@Body() dto:GarageJournalRichDraftDto){
  return this.service.saveRichDraft(req.user,carId,id,dto);
 }

 @Roles('PARTICIPANT')
 @Header('Cache-Control','private, no-store')
 @Put('cars/:carId/entries/:id/publication')
 publishEditorDocument(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('id') id:string,@Body() dto:GarageJournalRichPublishDto){
  return this.service.publishRichDraft(req.user,carId,id,dto);
 }

 @Roles('PARTICIPANT')
 @Header('Cache-Control','private, no-store')
 @Get('cars/:carId/project')
 projectSteps(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Query('page') page?:string){
  return this.project.list(req.user,carId,page);
 }

 @Roles('PARTICIPANT')
 @Header('Cache-Control','private, no-store')
 @Get('cars/:carId/project/versions')
 projectVersions(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Query('page') page?:string){
  return this.project.versions(req.user,carId,page);
 }

 @Roles('PARTICIPANT')
 @Post('cars/:carId/project')
 addProjectStep(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Body() dto:CreateGarageProjectStepDto){
  return this.project.create(req.user,carId,dto);
 }

 @Roles('PARTICIPANT')
 @Patch('cars/:carId/project/:id')
 editProjectStep(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('id') id:string,@Body() dto:UpdateGarageProjectStepDto){
  return this.project.update(req.user,carId,id,dto);
 }

 @Roles('ADMIN')
 @Header('Cache-Control','no-store')
 @Get('admin')
 moderation(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.service.moderation(req.user,page);}

 @Roles('ADMIN')
 @Patch('admin/:id')
 moderate(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:GarageJournalReviewDto){return this.service.moderate(req.user,id,dto);}
}
