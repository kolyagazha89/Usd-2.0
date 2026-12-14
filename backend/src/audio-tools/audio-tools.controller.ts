import {Body,Controller,Delete,Get,Header,HttpCode,Param,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Public} from '../auth/public.decorator';
import {Roles} from '../auth/roles.decorator';
import {AudioCalculationDto,SaveAudioCalculationDto} from './audio-tools.dto';
import {AudioToolsService} from './audio-tools.service';

@Controller('audio-tools')
export class AudioToolsController{
 constructor(private readonly service:AudioToolsService){}
 @Public()
 @HttpCode(200)
 @Header('Cache-Control','no-store')
 @Post('calculate')
 calculate(@Body() dto:AudioCalculationDto){return this.service.calculate(dto.kind,dto.inputs);}

 @Roles('PARTICIPANT')
 @Header('Cache-Control','private, no-store')
 @Get('cars/:carId/saved')
 saved(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Query('page') page?:string){
  return this.service.list(req.user,carId,page);
 }

 @Roles('PARTICIPANT')
 @Post('cars/:carId/saved')
 save(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Body() dto:SaveAudioCalculationDto){
  return this.service.save(req.user,carId,dto);
 }

 @Roles('PARTICIPANT')
 @Delete('cars/:carId/saved/:id')
 remove(@Req() req:AuthenticatedRequest,@Param('carId') carId:string,@Param('id') id:string){
  return this.service.remove(req.user,carId,id);
 }
}
