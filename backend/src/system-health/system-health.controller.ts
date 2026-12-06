import {Controller,ForbiddenException,Get,Header,Req,Query} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {MediaService} from '../media/media.service';
import {readReleaseInfo} from '../release-info';
import {operationalMetrics} from './operational-metrics';
import {readHostReport} from './host-report';
import {collectResourceMetrics} from './resource-metrics';
type Check={status:'ok'|'unavailable';elapsedMs:number};
async function probe(run:()=>Promise<unknown>):Promise<Check>{
 const start=performance.now();let timer:ReturnType<typeof setTimeout>|undefined;
 try{await Promise.race([Promise.resolve().then(run),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),2500)})]);return {status:'ok',elapsedMs:Math.round(performance.now()-start)}}catch{return {status:'unavailable',elapsedMs:Math.round(performance.now()-start)}}finally{if(timer)clearTimeout(timer)}
}
@Controller('admin/system-health')
@Roles('ADMIN')
export class SystemHealthController{
 constructor(private readonly db:PrismaService,private readonly media:MediaService){}
 private previous:{at:number;value:Awaited<ReturnType<SystemHealthController['snapshot']>>}|null=null;
 private pending:ReturnType<SystemHealthController['snapshot']>|null=null;
 @Get()
 @Header('Cache-Control','no-store')
 async get(@Req() req:AuthenticatedRequest){
  if(req.user?.role!=='ADMIN'||process.env.USD_VENUE_LAN_MODE==='true')throw new ForbiddenException('Технический центр доступен только ADMIN центрального сервера');
  if(this.previous&&Date.now()-this.previous.at<10000)return this.previous.value;
  if(this.pending)return this.pending;
  this.pending=this.snapshot().then(value=>{this.previous={at:Date.now(),value};return value}).finally(()=>{this.pending=null});
  return this.pending;
 }
 @Get('history')
 @Header('Cache-Control','no-store')
 history(@Req() req:AuthenticatedRequest,@Query('period') period?:string){
  if(req.user?.role!=='ADMIN'||process.env.USD_VENUE_LAN_MODE==='true')throw new ForbiddenException('Технический центр доступен только ADMIN центрального сервера');
  return operationalMetrics.chart(period==='week'?10080:period==='day'?1440:60);
 }
 private async snapshot(){
  const [resources,database,storage,push,hostReport,pushIssues]=await Promise.all([
   collectResourceMetrics(),
   probe(()=>this.db.$queryRaw`SELECT 1`),
   probe(()=>this.media.checkStorageHealth()),
   this.db.pushDelivery.groupBy({by:['status'],_count:true}).then(rows=>rows.map(r=>({status:r.status,count:r._count}))).catch(()=>null),
   readHostReport(),
   this.db.pushDelivery.groupBy({by:['status','lastStatusCode'],where:{status:{in:['FAILED','SKIPPED','RETRY']}},_count:true}).then(rows=>rows.map(r=>({status:r.status,code:r.lastStatusCode,count:r._count}))).catch(()=>null)
  ]);
  const backup=hostReport?.backup??null;
  return {revision:readReleaseInfo().revision,resources,database,storage,push,pushIssues,hostReport,http:operationalMetrics.summary(),backups:backup?{status:Date.now()-Date.parse(backup.completedAt)>36*3600000?'stale':'verified',completedAt:backup.completedAt,revision:backup.revision,reason:'Последний полный проверенный цикл с восстановлением; не подтверждает более поздние попытки'}:{status:'unknown',reason:'API не получает подтверждение восстановления резервной копии на Ubuntu'}};
 }
}
