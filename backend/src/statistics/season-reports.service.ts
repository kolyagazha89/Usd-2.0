import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { compareSeasons, summarizeSeason } from './season-summary';

@Injectable()
export class SeasonReportsService {
 constructor(private readonly prisma:PrismaService){}
 /** Batch reads: four queries regardless of the number of athletes or stages. */
 async getReport(seasonId:string,comparisonSeasonId?:string,stageFilter?:unknown){
  const validId=(value:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  if(!validId(seasonId)||(comparisonSeasonId!==undefined&&(!validId(comparisonSeasonId)||comparisonSeasonId===seasonId))){
   throw new BadRequestException('Выберите два разных действительных сезона для сравнения');
  }
  if(stageFilter!==undefined&&(typeof stageFilter!=='string'||stageFilter.length>511||!/^[1-9]\d{0,8}(,[1-9]\d{0,8})*$/.test(stageFilter))){
   throw new BadRequestException('Укажите номера этапов через запятую');
  }
  const stageNumbers=typeof stageFilter==='string'?stageFilter.split(',').map(Number):[];
  if(stageNumbers.length>50||new Set(stageNumbers).size!==stageNumbers.length){
   throw new BadRequestException('Выберите до 50 разных этапов');
  }
  const selected=new Set(stageNumbers);
  const numberFilter=selected.size?{stageNumber:{in:stageNumbers}}:{};
  const ids=[...new Set([seasonId,comparisonSeasonId].filter((id):id is string=>Boolean(id)))];
  const [seasons,stages,registrations,records]=await Promise.all([
   this.prisma.season.findMany({where:{id:{in:ids}},select:{id:true,name:true,year:true}}),
   this.prisma.stage.findMany({where:{seasonId:{in:ids},isDeleted:false},select:{id:true,seasonId:true,stageNumber:true,name:true,status:true,date:true,city:true},orderBy:[{seasonId:'asc'},{stageNumber:'asc'}]}),
   this.prisma.registration.findMany({
    where:{stage:{seasonId:{in:ids},isDeleted:false,...numberFilter}},
    select:{id:true,stageId:true,participantId:true,status:true,source:true,participantNumber:true,teamIdAtInspection:true,teamNameAtInspection:true,
     participant:{select:{createdAt:true,city:true,team:true}},
     classes:{select:{id:true,classId:true,numberId:true,
      class:{select:{id:true,name:true,sortOrder:true,direction:{select:{id:true,name:true,sortOrder:true}}}},
      results:{select:{id:true,place:true}},
     }},
    },
   }),
   this.prisma.record.findMany({
    where:{seasonId:{in:ids},...(selected.size?{stage:{isDeleted:false,...numberFilter}}:{})},
    select:{id:true,seasonId:true,stageId:true,class:{select:{direction:{select:{name:true}}}}},
   }),
  ]);
  const currentStages=stages.filter(stage=>stage.seasonId===seasonId);
  const currentNumbers=new Set(currentStages.map(stage=>stage.stageNumber));
  if(stageNumbers.some(number=>!currentNumbers.has(number))){
   throw new BadRequestException('В выбранном сезоне нет одного или нескольких этапов');
  }
  const availableStages=currentStages.map(({id,name,stageNumber})=>({id,name,stageNumber}));
  const reports=ids.map(id=>{
   const season=seasons.find(item=>item.id===id);
   if(!season)throw new NotFoundException('Сезон не найден');
   const scope=stages.filter(stage=>stage.seasonId===id&&(!selected.size||selected.has(stage.stageNumber)));
   const scopeIds=new Set(scope.map(stage=>stage.id));
   return summarizeSeason({
    season,stages:scope,
    registrations:registrations.filter(row=>scopeIds.has(row.stageId)),
    records:records.filter(record=>record.seasonId===id&&(!selected.size||(record.stageId!==null&&scopeIds.has(record.stageId)))),
   });
  });
  const result={success:true,report:reports[0],availableStages};
  if(!comparisonSeasonId)return result;
  const baselineNumbers=new Set(reports[1].stages.map(stage=>stage.stageNumber));
  const missingStageNumbers=stageNumbers.filter(number=>!baselineNumbers.has(number)).sort((a,b)=>a-b);
  if(missingStageNumbers.length)return {...result,comparisonUnavailable:{missingStageNumbers}};
  return {...result,comparison:compareSeasons(reports[1],reports[0])};
 }
}
