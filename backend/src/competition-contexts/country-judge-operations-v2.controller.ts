import {BadRequestException,Body,Controller,Get,Header,HttpCode,Param,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {readRegionalJudgeInspectionCapability,readRegionalJudgeInspectionTarget,readRegionalJudgeInspectionOperation,createRegionalJudgeVehicleInspection,readExactSticker} from './country-judge-vehicle-inspection-v2';
import {readMeasurementCapability,readMeasurementSticker,readMeasurementOperationReceipt,writeMeasurementCandidate} from './country-judge-measurement-v2';
function credential(req:AuthenticatedRequest,assignmentId:string,stageId:string,q:Record<string,unknown>){
 if(Object.keys(q).length)throw new BadRequestException('Недопустимые параметры запроса');
 return {user:req.user,authenticatedSessionFamilyId:req.authenticatedSessionFamilyId,authenticatedAccessExpiresAt:req.authenticatedAccessExpiresAt,assignmentId,stageId};
}
@Controller('competition-contexts/judges/me/assignments/:assignmentId/stages/:stageId')
export class CountryJudgeOperationsV2Controller{
 constructor(private readonly db:PrismaService){}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('inspection/capability')
 inspectionCapability(@Req() r:AuthenticatedRequest,@Param('assignmentId') a:string,@Param('stageId') s:string,@Query() q:Record<string,unknown>){return readRegionalJudgeInspectionCapability(this.db,credential(r,a,s,q));}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('inspection/number/:number')
 inspectionNumber(@Req() r:AuthenticatedRequest,@Param('assignmentId') a:string,@Param('stageId') s:string,@Param('number') n:string,@Query() q:Record<string,unknown>){return readRegionalJudgeInspectionTarget(this.db,credential(r,a,s,q),{kind:'number',number:readExactSticker(n)});}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('inspection/registration/:registrationId')
 inspectionRegistration(@Req() r:AuthenticatedRequest,@Param('assignmentId') a:string,@Param('stageId') s:string,@Param('registrationId') n:string,@Query() q:Record<string,unknown>){return readRegionalJudgeInspectionTarget(this.db,credential(r,a,s,q),{kind:'registration',registrationId:n});}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('inspection/operations/:operationId')
 inspectionReceipt(@Req() r:AuthenticatedRequest,@Param('assignmentId') a:string,@Param('stageId') s:string,@Param('operationId') n:string,@Query() q:Record<string,unknown>){return readRegionalJudgeInspectionOperation(this.db,credential(r,a,s,q),n);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @HttpCode(200) @Post('inspection')
 inspectionCreate(@Req() r:AuthenticatedRequest,@Param('assignmentId') a:string,@Param('stageId') s:string,@Body() b:unknown,@Query() q:Record<string,unknown>){return createRegionalJudgeVehicleInspection(this.db,credential(r,a,s,q),b);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('measurements/capability')
 measurementCapability(@Req() r:AuthenticatedRequest,@Param('assignmentId') a:string,@Param('stageId') s:string,@Query() q:Record<string,unknown>){return readMeasurementCapability(this.db,credential(r,a,s,q));}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('measurements/number/:number')
 measurementNumber(@Req() r:AuthenticatedRequest,@Param('assignmentId') a:string,@Param('stageId') s:string,@Param('number') n:string,@Query() q:Record<string,unknown>){return readMeasurementSticker(this.db,credential(r,a,s,q),n);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('measurements/operations/:operationId')
 measurementReceipt(@Req() r:AuthenticatedRequest,@Param('assignmentId') a:string,@Param('stageId') s:string,@Param('operationId') n:string,@Query() q:Record<string,unknown>){return readMeasurementOperationReceipt(this.db,credential(r,a,s,q),n);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @HttpCode(200) @Post('measurements')
 measurementCreate(@Req() r:AuthenticatedRequest,@Param('assignmentId') a:string,@Param('stageId') s:string,@Body() b:unknown,@Query() q:Record<string,unknown>){return writeMeasurementCandidate(this.db,credential(r,a,s,q),b);}
}
