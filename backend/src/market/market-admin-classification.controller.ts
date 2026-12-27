import {Body,Controller,Get,Header,HttpCode,Param,Post,Req} from '@nestjs/common';
import {IsIn,IsInt,IsString,IsUUID,Matches,Max,Min,ValidateIf} from 'class-validator';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {MarketAdminClassificationService} from './market-admin-classification.service';

const safeRef=/^[A-Za-z0-9_-]{1,128}$/;
const evidence=/^[^\x00-\x1f\x7f]{1,200}$/u;
class ApprovalRequestDto {
 @IsUUID('4') requestKey!:string;
 @IsInt() @Min(0) @Max(2147483646) expectedRevision!:number;
 @IsString() @Matches(evidence) evidenceRef!:string;
}
export class AdminMarkingApprovalDto extends ApprovalRequestDto {
 @IsIn(['REQUIRED','NOT_REQUIRED']) decision!:'REQUIRED'|'NOT_REQUIRED';
 @ValidateIf((_o,v)=>v!==undefined) @IsString() @Matches(/^\d{10}$/) tnVed?:string;
 @ValidateIf((_o,v)=>v!==undefined) @IsString() @Matches(/^\d{2}\.\d{2}\.\d{2}(?:\.\d{3})?$/) okpd2?:string;
 @ValidateIf((_o,v)=>v!==undefined) @IsString() @Matches(/^\d{14}$/) gtin?:string;
}
export class AdminSkuFiscalApprovalDto extends ApprovalRequestDto {
 @IsString() @Matches(safeRef) expectedMarkingApprovalId!:string;
 @IsInt() @Min(1) @Max(12) vatCode!:number;
}

@Roles('ADMIN')
@Controller('market/admin/stock/skus/:skuId/classification')
export class MarketAdminClassificationController {
 constructor(private readonly service:MarketAdminClassificationService){}

 @Header('Cache-Control','private, no-store') @Get()
 status(@Req() req:AuthenticatedRequest,@Param('skuId') skuId:string){return this.service.status(req.user,skuId);}

 @Header('Cache-Control','private, no-store') @Get('history')
 history(@Req() req:AuthenticatedRequest,@Param('skuId') skuId:string){return this.service.history(req.user,skuId);}

 @Header('Cache-Control','private, no-store') @Get('marking/submitted/:key')
 submittedMarking(@Req() req:AuthenticatedRequest,@Param('skuId') skuId:string,@Param('key') key:string){return this.service.submitted(req.user,skuId,key,'marking');}

 @Header('Cache-Control','private, no-store') @Get('fiscal/submitted/:key')
 submittedFiscal(@Req() req:AuthenticatedRequest,@Param('skuId') skuId:string,@Param('key') key:string){return this.service.submitted(req.user,skuId,key,'fiscal');}

 @Header('Cache-Control','private, no-store') @HttpCode(200) @Post('marking')
 postMarking(@Req() req:AuthenticatedRequest,@Param('skuId') skuId:string,@Body() dto:AdminMarkingApprovalDto){return this.service.postMarking(req.user,skuId,dto);}

 @Header('Cache-Control','private, no-store') @HttpCode(200) @Post('fiscal')
 postFiscal(@Req() req:AuthenticatedRequest,@Param('skuId') skuId:string,@Body() dto:AdminSkuFiscalApprovalDto){return this.service.postFiscal(req.user,skuId,dto);}
}
