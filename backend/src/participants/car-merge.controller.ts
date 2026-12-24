import { Body, Controller, Get, Header, Param, Post, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { Roles } from '../auth/roles.decorator';
import { CarMergeService } from './car-merge.service';

@Controller()
export class CarMergeController {
  constructor(private readonly service:CarMergeService){}
  @Roles('PARTICIPANT','ADMIN')
  @Header('Cache-Control','no-store')
  @Get('participants/me/car-merge-requests')
  mine(@Req() req:AuthenticatedRequest){return this.service.list(req.user.sub);}
  @Roles('PARTICIPANT','ADMIN')
  @Post('participants/me/car-merge-requests')
  submit(@Req() req:AuthenticatedRequest,@Body() body:unknown){return this.service.submit(req.user.sub,body);}
  @Roles('ADMIN')
  @Header('Cache-Control','no-store')
  @Get('admin/car-merges/requests')
  queue(@Req() req:AuthenticatedRequest){return this.service.list(req.user.sub,true);}
  @Roles('ADMIN')
  @Post('admin/car-merges/preview')
  preview(@Req() req:AuthenticatedRequest,@Body() body:unknown){return this.service.preview(req.user.sub,body);}
  @Roles('ADMIN')
  @Post('admin/car-merges/close-unused-venue-grant')
  closeUnusedVenueGrant(@Req() req:AuthenticatedRequest,@Body() body:unknown){return this.service.closeUnusedVenueGrant(req.user.sub,body);}
  @Roles('ADMIN')
  @Post('admin/car-merges/commit')
  commit(@Req() req:AuthenticatedRequest,@Body() body:unknown){return this.service.commit(req.user.sub,body);}
  @Roles('ADMIN')
  @Post('admin/car-merges/requests/:id/reject')
  reject(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.reject(req.user.sub,id);}
}
