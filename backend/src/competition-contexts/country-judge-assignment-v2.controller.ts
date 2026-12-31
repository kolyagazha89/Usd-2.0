import {BadRequestException,Body,Controller,Get,Header,HttpCode,Param,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {grantPartnerJudge,readOwnJudgeAssignments,readOwnJudgeCalendar,readCentralJudgeRoster,readPartnerJudgeCandidate,readPartnerJudgeRoster,revokeCentralJudge,revokePartnerJudge} from './country-judge-assignment-v2';
const query=(q:Record<string,unknown>,keys:string[]=[])=>(Object.keys(q).some(k=>!keys.includes(k))?(()=>{throw new BadRequestException('Недопустимые параметры запроса');})():q);
@Controller('competition-contexts')
export class CountryJudgeAssignmentV2Controller{
 constructor(private readonly db:PrismaService){}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('partner/judges/candidates/:participantId')
 candidate(@Req() r:AuthenticatedRequest,@Param('participantId') id:string,@Query() q:Record<string,unknown>){query(q);return readPartnerJudgeCandidate(this.db,r,id);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('partner/judges/assignments')
 roster(@Req() r:AuthenticatedRequest,@Query() q:Record<string,unknown>){return readPartnerJudgeRoster(this.db,r,query(q,['cursor']).cursor);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @HttpCode(200) @Post('partner/judges/assignments')
 grant(@Req() r:AuthenticatedRequest,@Body() b:unknown,@Query() q:Record<string,unknown>){query(q);return grantPartnerJudge(this.db,r,b);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @HttpCode(200) @Post('partner/judges/assignments/:assignmentId/revoke')
 revoke(@Req() r:AuthenticatedRequest,@Param('assignmentId') id:string,@Body() b:unknown,@Query() q:Record<string,unknown>){query(q);return revokePartnerJudge(this.db,r,id,b);}
 @Roles('ADMIN') @Header('Cache-Control','no-store') @Get('admin/judges/assignments')
 centralRoster(@Req() r:AuthenticatedRequest,@Query() q:Record<string,unknown>){query(q,['countryCode','cursor']);return readCentralJudgeRoster(this.db,r,q.countryCode,q.cursor);}
 @Roles('ADMIN') @Header('Cache-Control','no-store') @HttpCode(200) @Post('admin/judges/assignments/:assignmentId/revoke')
 centralRevoke(@Req() r:AuthenticatedRequest,@Param('assignmentId') id:string,@Body() b:unknown,@Query() q:Record<string,unknown>){query(q);return revokeCentralJudge(this.db,r,id,b);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('judges/me/assignments')
 own(@Req() r:AuthenticatedRequest,@Query() q:Record<string,unknown>){query(q);return readOwnJudgeAssignments(this.db,r);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('judges/me/assignments/:assignmentId/calendar')
 calendar(@Req() r:AuthenticatedRequest,@Param('assignmentId') id:string,@Query() q:Record<string,unknown>){query(q);return readOwnJudgeCalendar(this.db,r,id);}
}
