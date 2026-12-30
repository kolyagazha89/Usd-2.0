import {BadRequestException,Body,Controller,Get,Header,Param,Patch,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {editScopedStageDraft,getScopedStageDraftEdit} from './scoped-stage-draft-edit';
@Controller('competition-contexts')
export class ScopedStageDraftEditController{
 constructor(private readonly prisma:PrismaService){}
 @Roles('ADMIN')
 @Header('Cache-Control','no-store')
 @Get('admin/stages/:stageId/draft-edit')
 read(@Req() req:AuthenticatedRequest,@Param('stageId') stageId:string,@Query() query:Record<string,unknown>){
  const keys=['seriesCode','seasonId','year','hostCountryCode'];
  if(Object.keys(query).length!==keys.length||keys.some(k=>!Object.hasOwn(query,k)||typeof query[k]!=='string')||!/^\d{4}$/.test(query.year as string))throw new BadRequestException('Укажите точный контекст черновика этапа');
  return getScopedStageDraftEdit(this.prisma,req.user,stageId,{...query,year:Number(query.year)});
 }
 @Roles('ADMIN')
 @Header('Cache-Control','no-store')
 @Patch('admin/stages/:stageId/draft-edit')
 edit(@Req() req:AuthenticatedRequest,@Param('stageId') stageId:string,@Query() query:Record<string,unknown>,@Body() body:unknown){
  if(Object.keys(query).length)throw new BadRequestException('Параметры запроса не поддерживаются');
  return editScopedStageDraft(this.prisma,req.user,stageId,body,req.ip);
 }
}
