import {Body,Controller,Get,Header,HttpCode,Param,Patch,Post,Query,Req} from '@nestjs/common';
import {Roles} from '../auth/roles.decorator';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {PrismaService} from '../prisma/prisma.service';
import {listRegionalPartnerSeasons,readRegionalPartnerSeason,requireEmptyPartnerSeasonQuery,writeRegionalPartnerSeason} from './regional-partner-seasons';

@Controller('competition-contexts/partner/seasons')
@Roles('PARTICIPANT')
export class RegionalPartnerSeasonsController{
 constructor(private readonly db:PrismaService){}
 @Header('Cache-Control','no-store') @Get() list(@Req() req:AuthenticatedRequest,@Query() query:unknown){return listRegionalPartnerSeasons(this.db,req,query);}
 @Header('Cache-Control','no-store') @Get(':seasonId') read(@Req() req:AuthenticatedRequest,@Param('seasonId') id:string,@Query() query:unknown){return readRegionalPartnerSeason(this.db,req,id,query);}
 @Header('Cache-Control','no-store') @Post() @HttpCode(200) create(@Req() req:AuthenticatedRequest,@Body() body:unknown,@Query() query:unknown){requireEmptyPartnerSeasonQuery(query);return writeRegionalPartnerSeason(this.db,req,'CREATE',null,body);}
 @Header('Cache-Control','no-store') @Patch(':seasonId') edit(@Req() req:AuthenticatedRequest,@Param('seasonId') id:string,@Body() body:unknown,@Query() query:unknown){requireEmptyPartnerSeasonQuery(query);return writeRegionalPartnerSeason(this.db,req,'UPDATE',id,body);}
 @Header('Cache-Control','no-store') @Post(':seasonId/activate') @HttpCode(200) activate(@Req() req:AuthenticatedRequest,@Param('seasonId') id:string,@Body() body:unknown,@Query() query:unknown){requireEmptyPartnerSeasonQuery(query);return writeRegionalPartnerSeason(this.db,req,'ACTIVATE',id,body);}
 @Header('Cache-Control','no-store') @Post(':seasonId/close') @HttpCode(200) close(@Req() req:AuthenticatedRequest,@Param('seasonId') id:string,@Body() body:unknown,@Query() query:unknown){requireEmptyPartnerSeasonQuery(query);return writeRegionalPartnerSeason(this.db,req,'CLOSE',id,body);}
}
