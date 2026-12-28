import {Controller,Get,Header,Param,Query} from '@nestjs/common';
import {Public} from '../auth/public.decorator';
import {StudioCatalogService} from './studio-catalog.service';
@Controller('studios/public')
@Public()
export class StudioCatalogController{
 constructor(private readonly service:StudioCatalogService){}
 @Get() @Header('Cache-Control','no-store')
 list(@Query('page') page?:string,@Query('city') city?:string,@Query('q') q?:string){return this.service.list({page,city,q});}
 @Get('cities') @Header('Cache-Control','no-store')
 cities(@Query('page') page?:string,@Query('q') q?:string){return this.service.cities({page,q});}
 @Get(':id/owner') @Header('Cache-Control','no-store')
 owner(@Param('id') id:string){return this.service.owner(id);}
 @Get(':id/portfolio') @Header('Cache-Control','no-store')
 portfolio(@Param('id') id:string,@Query('page') page?:string){return this.service.portfolio(id,page);}
 @Get(':id/works/:workId') @Header('Cache-Control','no-store')
 work(@Param('id') id:string,@Param('workId') workId:string){return this.service.detail(id,workId);}
 @Get(':id') @Header('Cache-Control','no-store')
 detail(@Param('id') id:string){return this.service.detail(id);}
}
