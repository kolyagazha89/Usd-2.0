import type { Prisma } from '../generated/prisma/client';
import { russianStageWhere, russianRegistrationClassWhere } from '../common/sporting-scope';

// Only linked, published Russian records can be projected publicly in this
// phase. Legacy NULL is RU only because non-RU writes remain forbidden.
export function russianPublicRecordWhere(seasonId?:string): Prisma.RecordWhereInput {
  return {
    OR: [{seriesCode:'RU'},{seriesCode:null}],
    result:{registrationClass:russianRegistrationClassWhere(),registration:{stage:{
      ...russianStageWhere(), ...(seasonId?{seasonId}:{}), isDeleted:false,
      status:{in:['PUBLISHED','COMPLETED']}, resultsPublishedAt:{not:null},
    }}},
  };
}

type RecordProvenance = {
  resultId?:string|null; seriesCode?:string|null; classId?:string;
  stageId?:string|null; seasonId?:string|null;
  stage?:{id?:string;seasonId?:string}|null;
  result?:{
    id?:string; registrationId?:string;
    registration?:{id?:string;stage?:{id?:string;seasonId?:string;season?:{id?:string;seriesCode?:string|null}|null}|null}|null;
    registrationClass?:{registrationId?:string;classId?:string}|null;
  }|null;
};

/** Denormalized legacy IDs cannot override the canonical result provenance.
 * Contradictory or detached rows are excluded from public reads, not deleted.
 */
export function isProvenRussianRecord(record:RecordProvenance, seasonId?:string):boolean {
  const result=record.result, registration=result?.registration, stage=registration?.stage, season=stage?.season;
  if (!record.resultId || result?.id!==record.resultId ||
      !registration || !registration.id || registration.id!==result.registrationId ||
      !stage?.id || !season?.id || stage.seasonId!==season.id ||
      !record.classId || result.registrationClass?.classId!==record.classId ||
      result.registrationClass.registrationId!==registration.id) return false;
  if ((record.seriesCode!==null && record.seriesCode!=='RU') ||
      (season.seriesCode!==null && season.seriesCode!=='RU')) return false;
  if (record.stageId!=null && (record.stageId!==stage.id || record.stage?.id!==stage.id ||
      record.stage.seasonId!==season.id)) return false;
  if (record.stageId==null && record.stage!=null) return false;
  if (record.seasonId!=null && record.seasonId!==season.id) return false;
  return seasonId===undefined || season.id===seasonId;
}

/** Public Result embeds Record scalars. Validate them against that same
 * canonical result; do not allow an inconsistent nested record to bypass
 * the records endpoint's provenance checks.
 */
export function filterEmbeddedRussianRecords(result:{
  id?:string;registrationId?:string;
  registration?:{id?:string;stage?:{ id?:string; seasonId?:string; season?:{id?:string;seriesCode?:string|null}|null }|null }|null;
  registrationClass?:{registrationId?:string;class?:{id?:string}|null}|null;
  records?:Array<{resultId?:string|null;seriesCode?:string|null;stageId?:string|null;seasonId?:string|null;classId?:string}>;
}):unknown[]|undefined {
  if(!Array.isArray(result.records))return undefined;
  const registration=result.registration,stage=registration?.stage, classId=result.registrationClass?.class?.id;
  if(!result.id||!registration?.id||registration.id!==result.registrationId||
    registration.id!==result.registrationClass?.registrationId||!stage?.id||
    !stage.season?.id||stage.seasonId!==stage.season.id||
    (stage.season.seriesCode!==null&&stage.season.seriesCode!=='RU')||!classId)return [];
  const seasonId=stage.season.id;
  return result.records.filter(record=>Boolean(
    record.resultId===result.id && record.classId===classId &&
    (record.seriesCode===null||record.seriesCode==='RU') &&
    (record.stageId==null||record.stageId===stage.id) &&
    (record.seasonId==null||record.seasonId===seasonId)));
}
