import {Controller,ForbiddenException,Get,Header,Req,Query} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {MediaService} from '../media/media.service';
import {readReleaseInfo} from '../release-info';
import {operationalMetrics} from './operational-metrics';
import {readHostReport} from './host-report';
import {collectResourceMetrics} from './resource-metrics';
import {BoundedSingleFlight} from './bounded-single-flight';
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
 private readonly pendingDatabase=new BoundedSingleFlight<boolean>(2500);
 private readonly pendingPush=new BoundedSingleFlight<{totals:{status:string;count:number}[];issues:{status:string;code:number|null;count:number}[]}>(2500);
 private async databaseHealth():Promise<Check>{
  const start=performance.now();
  const result=await this.pendingDatabase.run(async()=>{await this.db.$queryRaw`SELECT 1`;return true});
  return {status:result===true?'ok':'unavailable',elapsedMs:Math.round(performance.now()-start)};
 }
 private async pushDiagnostics(){
  return this.pendingPush.run(async()=>{
   const rows=await this.db.pushDelivery.groupBy({by:['status','lastStatusCode'],_count:true});
   const totals=new Map<string,number>();for(const row of rows)totals.set(row.status,(totals.get(row.status)??0)+row._count);
   return {totals:[...totals].map(([status,count])=>({status,count})),issues:rows.filter(r=>['FAILED','SKIPPED','RETRY'].includes(r.status)).map(r=>({status:r.status,code:r.lastStatusCode,count:r._count}))};
  });
 }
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
  const [resources,database,storage,pushData,hostReport]=await Promise.all([
   collectResourceMetrics(),
   this.databaseHealth(),
   probe(()=>this.media.checkStorageHealth()),
   this.pushDiagnostics(),
   readHostReport()
  ]);
  const backup=hostReport?.backup??null;
  return {revision:readReleaseInfo().revision,resources,database,storage,push:pushData?.totals??null,pushIssues:pushData?.issues??null,hostReport,http:operationalMetrics.summary(),backups:backup?{status:Date.now()-Date.parse(backup.completedAt)>36*3600000?'stale':'verified',completedAt:backup.completedAt,revision:backup.revision,reason:'Последний полный проверенный цикл с восстановлением; не подтверждает более поздние попытки'}:{status:'unknown',reason:'API не получает подтверждение восстановления резервной копии на Ubuntu'}};
 }
}
