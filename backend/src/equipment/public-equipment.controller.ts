import {Body,Controller,Delete,Get,Header,Param,Patch,Put,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {ReviewDecisionDto,ReviewInputDto} from './equipment-review.dto';
import {EquipmentReviewService} from './equipment-review.service';
import {Public} from '../auth/public.decorator';
import {PublicEquipmentService} from './public-equipment.service';

@Controller('equipment')
export class PublicEquipmentController{
 constructor(private readonly service:PublicEquipmentService,private readonly reviews:EquipmentReviewService){}
 @Public()
 @Header('Cache-Control','no-store')
 @Get()
 list(@Query('q') q?:string,@Query('category') category?:string,@Query('page') page?:string,@Query('brand') brand?:string){
  return this.service.list(q,category,page,brand);
 }

 @Public() @Header('Cache-Control','no-store') @Get('brands')
 brands(@Query('q') q?:string,@Query('page') page?:string){return this.service.brands(q,page);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/reviews')
 reviewQueue(@Req() req:AuthenticatedRequest,@Query('state') state?:string,@Query('page') page?:string){
  return this.reviews.manage(req.user,state,page);
 }
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Patch('admin/reviews/:id')
 reviewDecision(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:ReviewDecisionDto){
  return this.reviews.decide(req.user,id,dto);
 }
 @Public() @Header('Cache-Control','no-store') @Get(':id/reviews')
 publicReviews(@Param('id') id:string,@Query('page') page?:string){return this.reviews.publicList(id,page);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get(':id/reviews/me')
 ownReview(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.reviews.own(req.user,id);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Put(':id/reviews/me')
 saveReview(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:ReviewInputDto){return this.reviews.save(req.user,id,dto);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Delete(':id/reviews/me')
 removeReview(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.reviews.remove(req.user,id);}
 @Public()
 @Header('Cache-Control','no-store')
 @Get(':id')
 detail(@Param('id') id:string,@Query('installs') installs?:string,@Query('results') results?:string,@Query('unit') unit?:string,@Query('class') cls?:string){
  return this.service.detail(id,installs,results,unit,cls);
 }
}
