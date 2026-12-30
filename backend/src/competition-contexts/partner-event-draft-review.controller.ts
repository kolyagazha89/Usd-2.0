import {BadRequestException,Body,Controller,Get,Header,HttpCode,Param,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {readCentralPartnerProposal,readCentralPartnerProposals,writeCentralPartnerReview} from './partner-event-draft-review';
const noQuery=(q:Record<string,unknown>)=>{if(Object.keys(q).length)throw new BadRequestException('Параметры запроса не поддерживаются');};
@Controller('competition-contexts/admin/partner-event-proposals')
export class PartnerEventDraftReviewController{
 constructor(private readonly prisma:PrismaService){}
 @Roles('ADMIN') @Header('Cache-Control','no-store') @Get()
 list(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>){return readCentralPartnerProposals(this.prisma,req,query);}
 @Roles('ADMIN') @Header('Cache-Control','no-store') @Get(':proposalId')
 detail(@Req() req:AuthenticatedRequest,@Param('proposalId') id:string,@Query() query:Record<string,unknown>){noQuery(query);return readCentralPartnerProposal(this.prisma,req,id);}
 @Roles('ADMIN') @Header('Cache-Control','no-store') @HttpCode(200) @Post(':proposalId/review')
 review(@Req() req:AuthenticatedRequest,@Param('proposalId') id:string,@Body() body:unknown,@Query() query:Record<string,unknown>){noQuery(query);return writeCentralPartnerReview(this.prisma,req,id,body);}
}
