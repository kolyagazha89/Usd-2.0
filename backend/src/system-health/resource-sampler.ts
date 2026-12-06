import {Injectable,OnModuleInit,OnModuleDestroy} from '@nestjs/common';
import {collectResourceMetrics} from './resource-metrics';
import {operationalMetrics} from './operational-metrics';
@Injectable()
export class ResourceSampler implements OnModuleInit,OnModuleDestroy{
 private timer:ReturnType<typeof setTimeout>|undefined;private stopped=false;
 onModuleInit(){if(process.env.NODE_ENV==='production'&&process.env.USD_VENUE_LAN_MODE!=='true')void this.tick()}
 onModuleDestroy(){this.stopped=true;clearTimeout(this.timer)}
 private async tick(){
  try{const r=await collectResourceMetrics();const percentage=(used:number|undefined,total:number|null|undefined)=>used!=null&&total!=null&&total>0?Math.round(used/total*1000)/10:null;
   if(!this.stopped)operationalMetrics.sample({at:Date.parse(r.sampledAt),cpu:r.host.cpuPercent,ram:percentage(r.host.memory?.used,r.host.memory?.total),apiRam:percentage(r.container.memory?.used,r.container.memory?.limit)});
  }catch{/* Diagnostics cannot block judging or startup. */}finally{if(!this.stopped){this.timer=setTimeout(()=>void this.tick(),60000);this.timer.unref()}}
 }
}
