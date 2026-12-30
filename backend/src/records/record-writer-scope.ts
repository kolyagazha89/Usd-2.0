import { ConflictException } from '@nestjs/common';

/** Phase gate: no other series may mutate sport records yet. */
export function requireRecordWriterSeries(series: unknown): 'RU' {
  if(series!=='RU')throw new ConflictException('Спортивная серия недоступна для записи рекордов');
  return series;
}

/** Only an actual linked season can establish legacy Russian provenance. */
export function recordWriterSeriesOfSeason(season:{id?:string;seriesCode?:string|null}|null|undefined):'RU' {
  if(!season?.id||(season.seriesCode!==null&&season.seriesCode!=='RU'))
    throw new ConflictException('Не подтверждена российская принадлежность сезона');
  return 'RU';
}

export function recordWriterSeriesOfResult(result:any):'RU' {
 const registration=result?.registration,stage=registration?.stage,entry=result?.registrationClass,number=entry?.number;
 if(!result?.id||!registration?.id||result.registrationId!==registration.id||
    !entry?.id||result.registrationClassId!==entry.id||entry.registrationId!==registration.id||
    !entry.classId||!stage?.id||registration.stageId!==stage.id||
    !stage.season?.id||stage.seasonId!==stage.season.id||
    !number?.id||entry.numberId!==number.id||number.registrationId!==registration.id||number.stageId!==stage.id)
  throw new ConflictException('Не подтверждена принадлежность результата регистрации, классу и этапу');
 return recordWriterSeriesOfSeason(stage.season);
}
