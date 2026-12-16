import {Body,Controller,Get,Header,Param,Patch,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {StudioApplyDto,StudioCabinetDto,StudioDecisionDto} from './studio-applications.dto';
import {StudioApplicationsService} from './studio-applications.service';

@Controller('studio-applications')
export class StudioApplicationsController{
 constructor(private readonly service:StudioApplicationsService){}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('me')
 mine(@Req() req:AuthenticatedRequest){return this.service.mine(req.user);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Post('me')
 submit(@Req() req:AuthenticatedRequest,@Body() dto:StudioApplyDto){return this.service.submit(req.user,dto);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('me/cabinet')
 cabinet(@Req() req:AuthenticatedRequest){return this.service.cabinet(req.user);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Patch('me/cabinet/:id')
 saveCabinet(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:StudioCabinetDto){
  return this.service.saveCabinet(req.user,id,dto);
 }
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin')
 queue(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.service.queue(req.user,page);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Patch('admin/:id')
 decide(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:StudioDecisionDto){return this.service.decide(req.user,id,dto);}
}
