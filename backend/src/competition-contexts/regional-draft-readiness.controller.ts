import {BadRequestException,Controller,Get,Header,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {regionalDraftReadiness} from './regional-draft-readiness';
@Controller('competition-contexts')
export class RegionalDraftReadinessController{
 constructor(private readonly prisma:PrismaService){}
 @Roles('ADMIN')
 @Header('Cache-Control','no-store')
 @Get('admin/draft-creation/readiness')
 readiness(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>){
  const keys=query.kind==='STAGE'?['kind','seriesCode','year','seasonId']:['kind','seriesCode','year'];
  if(Object.keys(query).length!==keys.length||keys.some(k=>!Object.hasOwn(query,k)||typeof query[k]!=='string')||!/^\d{4}$/.test(query.year as string))throw new BadRequestException('Укажите точную серию, год и при необходимости ID сезона');
  return regionalDraftReadiness(this.prisma,req.user,{...query,year:Number(query.year)});
 }
}
