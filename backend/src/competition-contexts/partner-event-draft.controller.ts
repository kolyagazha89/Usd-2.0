import {BadRequestException,Body,Controller,Get,Header,HttpCode,Param,Patch,Post,Query,Req} from '@nestjs/common';
import {Roles} from '../auth/roles.decorator';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {PrismaService} from '../prisma/prisma.service';
import {readPartnerEventDraftAuthority,writePartnerEventDraftAuthority,readPartnerEventProposals,readPartnerEventProposal,writePartnerEventProposal} from './partner-event-draft';
const noQuery=(q:Record<string,unknown>)=>{if(Object.keys(q).length)throw new BadRequestException('Параметры запроса не поддерживаются');};
@Controller('competition-contexts')
export class PartnerEventDraftController{
 constructor(private readonly prisma:PrismaService){}
 @Roles('ADMIN') @Header('Cache-Control','no-store') @Get('admin/regional-staff/users/:userId/event-draft-authority')
 authority(@Req() req:AuthenticatedRequest,@Param('userId') userId:string,@Query() query:Record<string,unknown>){noQuery(query);return readPartnerEventDraftAuthority(this.prisma,req,userId);}
 @Roles('ADMIN') @Header('Cache-Control','no-store') @HttpCode(200) @Post('admin/regional-staff/users/:userId/event-draft-authority')
 changeAuthority(@Req() req:AuthenticatedRequest,@Param('userId') userId:string,@Body() body:unknown,@Query() query:Record<string,unknown>){noQuery(query);return writePartnerEventDraftAuthority(this.prisma,req,userId,body);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('partner/event-drafts')
 list(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>){noQuery(query);return readPartnerEventProposals(this.prisma,req);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('partner/event-drafts/:proposalId')
 detail(@Req() req:AuthenticatedRequest,@Param('proposalId') proposalId:string,@Query() query:Record<string,unknown>){noQuery(query);return readPartnerEventProposal(this.prisma,req,proposalId);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @HttpCode(200) @Post('partner/event-drafts')
 create(@Req() req:AuthenticatedRequest,@Body() body:unknown,@Query() query:Record<string,unknown>){noQuery(query);return writePartnerEventProposal(this.prisma,req,null,body);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Patch('partner/event-drafts/:proposalId')
 edit(@Req() req:AuthenticatedRequest,@Param('proposalId') proposalId:string,@Body() body:unknown,@Query() query:Record<string,unknown>){noQuery(query);return writePartnerEventProposal(this.prisma,req,proposalId,body);}
}
