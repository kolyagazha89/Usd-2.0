import {Controller,Get,Header,Param,Query} from '@nestjs/common';
import {Public} from '../auth/public.decorator';
import {PublicEquipmentService} from './public-equipment.service';

@Controller('equipment')
export class PublicEquipmentController{
 constructor(private readonly service:PublicEquipmentService){}
 @Public()
 @Header('Cache-Control','no-store')
 @Get()
 list(@Query('q') q?:string,@Query('category') category?:string,@Query('page') page?:string){
  return this.service.list(q,category,page);
 }

 @Public()
 @Header('Cache-Control','no-store')
 @Get(':id')
 detail(@Param('id') id:string,@Query('installs') installs?:string,@Query('results') results?:string,@Query('unit') unit?:string,@Query('class') cls?:string){
  return this.service.detail(id,installs,results,unit,cls);
 }
}
