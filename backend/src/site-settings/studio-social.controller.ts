import {Controller,Delete,Get,Header,Param,Put,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Public} from '../auth/public.decorator';
import {Roles} from '../auth/roles.decorator';
import {StudioSocialService,type StudioFeedQuery} from './studio-social.service';

@Controller('studio-social')
export class StudioSocialController{
 constructor(private readonly service:StudioSocialService){}
 @Public()
 @Get('status')
 @Header('Cache-Control','no-store')
 status(){return this.service.status();}
 @Public()
 @Get('feed')
 @Header('Cache-Control','no-store')
 feed(@Query() query:StudioFeedQuery){return this.service.feed(query);}
 @Roles('PARTICIPANT')
 @Get('feed/me')
 @Header('Cache-Control','private, no-store')
 mine(@Req() req:AuthenticatedRequest,@Query() query:StudioFeedQuery){return this.service.feed(query,req.user);}
 @Roles('PARTICIPANT')
 @Get('studios/:id/follow')
 @Header('Cache-Control','private, no-store')
 followState(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.follow(req.user,id,'read');}
 @Roles('PARTICIPANT')
 @Put('studios/:id/follow')
 @Header('Cache-Control','private, no-store')
 follow(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.follow(req.user,id,'follow');}
 @Roles('PARTICIPANT')
 @Delete('studios/:id/follow')
 @Header('Cache-Control','private, no-store')
 unfollow(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.follow(req.user,id,'unfollow');}
}
