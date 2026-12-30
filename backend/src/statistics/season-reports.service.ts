import { russianSeasonWhere, russianStageWhere, russianRegistrationClassWhere, russianResultWhere } from '../common/sporting-scope';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {Prisma} from '../generated/prisma/client';
import {readRussianRecordIds} from '../common/sporting-projection-scope';
import { compareSeasons, summarizeSeason } from './season-summary';
import {measuredSeasonAthletes,readSeasonRetention,summarizeSeasonRetention} from './season-retention';
import { appliedSeasonFilters, seasonReportFacets, scopeSeasonEntries, type SeasonFilters } from './season-report-filters';

@Injectable()
export class SeasonReportsService {
 constructor(private readonly prisma:PrismaService){}
 /** Four report reads, one record proof batch and one historical batch for both cohorts; no per-athlete queries. */
 async getReport(seasonId:string,comparisonSeasonId?:string,stageFilter?:unknown,filters:SeasonFilters={}){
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
  if(Object.values(filters).some(value=>value!==undefined&&(typeof value!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(value)))){
   throw new BadRequestException('Недействительный фильтр направления, класса или команды');
  }
  const selected=new Set(stageNumbers);
  const numberFilter=selected.size?{stageNumber:{in:stageNumbers}}:{};
  const ids=[...new Set([seasonId,comparisonSeasonId].filter((id):id is string=>Boolean(id)))];
  const [seasons,stages,registrations,records]=await Promise.all([
   this.prisma.season.findMany({where:{id:{in:ids},...russianSeasonWhere()},select:{id:true,name:true,year:true,seriesCode:true}}),
   this.prisma.stage.findMany({where:{seasonId:{in:ids},isDeleted:false,...russianStageWhere()},select:{id:true,seasonId:true,stageNumber:true,name:true,status:true,date:true,city:true},orderBy:[{seasonId:'asc'},{stageNumber:'asc'}]}),
   this.prisma.registration.findMany({
    where:{stage:{seasonId:{in:ids},isDeleted:false,...russianStageWhere()}},
    select:{id:true,stageId:true,participantId:true,status:true,source:true,participantNumber:true,teamIdAtInspection:true,teamNameAtInspection:true,
     participant:{select:{createdAt:true,city:true,team:true}},
     classes:{where:russianRegistrationClassWhere(),select:{id:true,classId:true,numberId:true,
      class:{select:{id:true,name:true,sortOrder:true,direction:{select:{id:true,name:true,sortOrder:true}}}},
      results:{where:russianResultWhere(),select:{id:true,place:true,value:true,unit:true,verificationStatus:true,isHistorical:true}},
     }},
    },
   }),
   this.prisma.$transaction(async tx=>{
    const proofIds=await readRussianRecordIds(tx,{reportSeasonIds:ids,stageNumbers});
    return tx.record.findMany({
    where:{id:{in:proofIds},seasonId:{in:ids},...(selected.size?{stage:{isDeleted:false,...numberFilter}}:{})},
    select:{id:true,seasonId:true,stageId:true,classId:true,resultId:true,class:{select:{direction:{select:{id:true,name:true}}}}},
    });
   },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead}),
  ]);
  if (ids.some(id => !seasons.some(season => season.id === id))) throw new NotFoundException('Сезон не найден');
  const currentStages=stages.filter(stage=>stage.seasonId===seasonId);
  const currentNumbers=new Set(currentStages.map(stage=>stage.stageNumber));
  if(stageNumbers.some(number=>!currentNumbers.has(number))){
   throw new BadRequestException('В выбранном сезоне нет одного или нескольких этапов');
  }
  const availableStages=currentStages.map(({id,name,stageNumber})=>({id,name,stageNumber}));
  const stageSeason=new Map(stages.map(stage=>[stage.id,stage.seasonId]));
  const currentFacets=seasonReportFacets(registrations.filter(row=>stageSeason.get(row.stageId)===seasonId));
  const appliedFilters=appliedSeasonFilters(currentFacets,filters);
  if(!appliedFilters)throw new BadRequestException('Направление, класс или команда не найдены в выбранном сезоне');
  const scopedReports=ids.map(id=>{
   const season=seasons.find(item=>item.id===id);
   if(!season||(season.seriesCode!==null&&season.seriesCode!=='RU'))throw new NotFoundException('Сезон не найден');
   const scope=stages.filter(stage=>stage.seasonId===id&&(!selected.size||selected.has(stage.stageNumber)));
   const scopeIds=new Set(scope.map(stage=>stage.id));
   const scoped=scopeSeasonEntries(
    registrations.filter(row=>scopeIds.has(row.stageId)),
    records.filter(record=>record.seasonId===id&&(!selected.size||(record.stageId!==null&&scopeIds.has(record.stageId)))),
    filters,
   );
   const report=summarizeSeason({season:{id:season.id,name:season.name,year:season.year},stages:scope,...scoped});
   if(filters.teamId)report.notes.push('Команда определяется на момент инспекции. Рекорды без связи с результатом этой команды не включены.');
   if(filters.directionId||filters.classId||filters.teamId)report.notes.push('Число этапов относится к выбранному периоду, остальные показатели учитывают фильтры.');
   return {report,cohort:{seasonId:season.id,seriesCode:'RU' as const,year:season.year,participantIds:measuredSeasonAthletes(scope,scoped.registrations)}};
  });
  const historical=await readSeasonRetention(this.prisma,scopedReports.map(({cohort})=>cohort));
  const bySeasonId=new Map(historical.map(row=>[row.seasonId,row]));
  const reports=scopedReports.map(({report,cohort})=>({
   ...report,retention:summarizeSeasonRetention(cohort.participantIds.length,bySeasonId.get(cohort.seasonId)),
  }));
  const result={success:true,report:reports[0],availableStages,facets:currentFacets,appliedFilters};
  if(!comparisonSeasonId)return result;
  const baselineNumbers=new Set(reports[1].stages.map(stage=>stage.stageNumber));
  const missingStageNumbers=stageNumbers.filter(number=>!baselineNumbers.has(number)).sort((a,b)=>a-b);
  if(missingStageNumbers.length)return {...result,comparisonUnavailable:{missingStageNumbers}};
  if(Object.values(filters).some(Boolean)){
   const baselineFacets=seasonReportFacets(registrations.filter(row=>stageSeason.get(row.stageId)===comparisonSeasonId));
   if(!appliedSeasonFilters(baselineFacets,filters))return {...result,comparisonUnavailable:{missingFilters:true}};
  }
  return {...result,comparison:compareSeasons(reports[1],reports[0])};
 }
}
